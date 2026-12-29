//! Générateur du site statique de l'Espace Aylou.
//!
//! `content/*.toml` (textes, horaires) + `templates/*.html` (mise en page)
//! + `static/` (images, polices, CSS) + `linen/` et `pond/` (le lin, le bassin) => `dist/`, prêt à servir.
//!
//! Variables d'environnement :
//! - `BASE_PATH` : préfixe des liens (`/aylou.ch` sur github.io, vide sur aylou.ch)
//! - `SITE_URL`  : adresse publique, pour les balises de référencement

use std::{
    collections::BTreeMap,
    env, fs,
    hash::{DefaultHasher, Hash, Hasher},
    path::{Path, PathBuf},
    process::Command,
};

use anyhow::{Context, Result, bail};
use minijinja::{Environment, UndefinedBehavior, Value, context, path_loader};
use serde::{Deserialize, Serialize};

const OUT: &str = "dist";

#[derive(Deserialize, Serialize)]
struct Page {
    /// Nom du modèle, sans extension.
    template: String,
    /// Chemin public, par exemple `/cours/`.
    path: String,
    title: String,
    description: String,
    /// Libellé dans le menu ; absent = pas dans le menu.
    menu: Option<String>,
    /// Exclut la page du plan du site (la page 404, par exemple).
    #[serde(default)]
    hidden: bool,
}

#[derive(Deserialize)]
struct Pages {
    page: Vec<Page>,
    #[serde(default)]
    redirection: Vec<Redirect>,
}

/// GitHub Pages ne sait pas rediriger : on publie une page qui le fait.
#[derive(Deserialize)]
struct Redirect {
    de: String,
    vers: String,
}

fn main() -> Result<()> {
    let base = env::var("BASE_PATH").unwrap_or_default();
    let base = base.trim_end_matches('/').to_owned();
    let site_url = env::var("SITE_URL").unwrap_or_else(|_| "https://aylou.ch".into());
    let site_url = site_url.trim_end_matches('/').to_owned();

    compile_simulation("linen", "static/lin")?;
    compile_simulation("pond", "static/bassin")?;
    let pages: Pages =
        toml::from_str(&read("content/pages.toml")?).context("content/pages.toml")?;
    let data = load_content(Path::new("content"))?;

    let mut env = Environment::new();
    env.set_loader(path_loader("templates"));
    // Une faute de frappe dans un modèle doit casser la construction, pas la page.
    env.set_undefined_behavior(UndefinedBehavior::SemiStrict);
    env.set_trim_blocks(true);
    env.set_lstrip_blocks(true);
    env.add_filter("urlencode_all", percent_encode);
    env.add_filter("tel", |s: String| s.replace(' ', ""));
    env.add_filter("date", french_date);
    env.add_filter("markdown", |s: String| {
        let mut html = String::new();
        pulldown_cmark::html::push_html(&mut html, pulldown_cmark::Parser::new(&s));
        Value::from_safe_string(html)
    });
    let code = Code::read(Path::new("static"))?;
    let modules = code.import_map(&base);
    env.add_function("modules", move || Value::from_safe_string(modules.clone()));
    let prefix = base.clone();
    env.add_function("url", move |path: String| {
        Value::from_safe_string(format!("{prefix}{}", code.versioned(&path)))
    });
    let origin = site_url.clone();
    env.add_function("absolute", move |path: String| {
        Value::from_safe_string(format!("{origin}{path}"))
    });
    env.add_function("dimensions", dimensions);
    let prefix = base.clone();
    env.add_function("srcset", move |name: String, sizes: String| {
        srcset(&prefix, &name, &sizes)
    });

    if Path::new(OUT).exists() {
        fs::remove_dir_all(OUT)?;
    }
    copy_dir(Path::new("static"), Path::new(OUT))?;

    for page in &pages.page {
        let html = env
            .get_template(&format!("{}.html", page.template))?
            .render(context! { page, pages => pages.page, data })
            .with_context(|| format!("page {}", page.path))?;
        let html = french_spacing(&html);
        let file = if page.path.ends_with('/') {
            format!("{OUT}{}index.html", page.path)
        } else {
            format!("{OUT}{}", page.path)
        };
        write(&file, &html)?;
        println!("{file}");
    }

    for r in &pages.redirection {
        write(
            &format!("{OUT}{}index.html", r.de),
            &format!(
                "<!DOCTYPE html>\n<html lang=\"fr\"><meta charset=\"utf-8\"><title>Espace Aylou</title>\n\
                 <link rel=\"canonical\" href=\"{site_url}{to}\">\n\
                 <meta http-equiv=\"refresh\" content=\"0; url={base}{to}\">\n\
                 <a href=\"{base}{to}\">Cette page a déménagé</a></html>\n",
                to = r.vers
            ),
        )?;
    }

    write(
        &format!("{OUT}/sitemap.xml"),
        &sitemap(&site_url, &pages.page),
    )?;
    write(
        &format!("{OUT}/robots.txt"),
        &format!("User-agent: *\nAllow: /\n\nSitemap: {site_url}/sitemap.xml\n"),
    )?;
    check_links(Path::new(OUT), &base)
}

/// Compile une simulation pour les navigateurs, et la pose à côté des scripts qui s'en servent.
fn compile_simulation(package: &str, folder: &str) -> Result<()> {
    const TARGET: &str = "wasm32-unknown-unknown";
    let cargo = env::var("CARGO").unwrap_or_else(|_| "cargo".into());
    let status = Command::new(cargo)
        .args(["build", "--quiet", "--locked", "--package", package])
        .args(["--profile", "wasm", "--target", TARGET])
        .args(["--target-dir", "target/simulations"])
        .status()
        .context("cargo")?;
    if !status.success() {
        bail!("{package} ne se compile pas ; s'il manque {TARGET} : rustup target add {TARGET}");
    }
    let built = format!("target/simulations/{TARGET}/wasm/{package}.wasm");
    fs::copy(&built, format!("{folder}/{package}.wasm")).context(built)?;
    Ok(())
}

/// Charge chaque `content/<nom>.toml` sous la clé `<nom>`.
fn load_content(dir: &Path) -> Result<BTreeMap<String, Value>> {
    let mut data = BTreeMap::new();
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.extension().is_some_and(|e| e == "toml") {
            let name = path.file_stem().unwrap().to_string_lossy().into_owned();
            let table: toml::Table = toml::from_str(&fs::read_to_string(&path)?)
                .with_context(|| path.display().to_string())?;
            data.insert(name, Value::from_serialize(table));
        }
    }
    Ok(data)
}

/// Styles, scripts et simulation du site. Les navigateurs gardent chaque fichier quelques minutes : une empreinte
/// commune dans leurs adresses évite qu'une page neuve tourne avec un ancien style ou un ancien script.
struct Code {
    /// Chemins publics, par exemple `/lin/scene.js`.
    paths: Vec<String>,
    version: String,
}

impl Code {
    fn read(dir: &Path) -> Result<Self> {
        let mut files = Vec::new();
        for extension in ["css", "js", "wasm"] {
            list_files(dir, extension, &mut files)?;
        }
        files.sort();
        let mut hasher = DefaultHasher::new();
        let mut paths = Vec::new();
        for file in &files {
            let path = format!("/{}", file.strip_prefix(dir)?.display());
            (&path, fs::read(file)?).hash(&mut hasher);
            paths.push(path);
        }
        Ok(Self {
            paths,
            version: format!("{:016x}", hasher.finish()),
        })
    }

    fn versioned(&self, path: &str) -> String {
        if self.paths.iter().any(|p| p == path) {
            format!("{path}?v={}", self.version)
        } else {
            path.to_owned()
        }
    }

    /// Fait suivre l'empreinte aux modules que les scripts importent entre eux.
    fn import_map(&self, base: &str) -> String {
        let entries: Vec<String> = self
            .paths
            .iter()
            .filter(|p| p.ends_with(".js"))
            .map(|p| format!("\"{base}{p}\":\"{base}{}\"", self.versioned(p)))
            .collect();
        format!(
            "<script type=\"importmap\">{{\"imports\":{{{}}}}}</script>",
            entries.join(",")
        )
    }
}

fn sitemap(site_url: &str, pages: &[Page]) -> String {
    let urls: String = pages
        .iter()
        .filter(|p| !p.hidden)
        .map(|p| format!("  <url><loc>{site_url}{}</loc></url>\n", p.path))
        .collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\
         <urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n{urls}</urlset>\n"
    )
}

/// Espaces insécables du français (« mot », mot ?), dans le texte seulement :
/// ni dans les balises, ni dans les scripts.
fn french_spacing(html: &str) -> String {
    let mut out = String::with_capacity(html.len() + 1024);
    let mut rest = html;
    let mut script = false;
    while !rest.is_empty() {
        let (text, tail) = rest.split_at(rest.find('<').unwrap_or(rest.len()));
        if script {
            out.push_str(text);
        } else {
            let mut text = text.replace("« ", "«\u{a0}");
            for mark in ["»", ":", ";", "?", "!", "♡", "–", "—"] {
                text = text.replace(&format!(" {mark}"), &format!("\u{a0}{mark}"));
            }
            out.push_str(&text);
        }
        let (tag, tail) = tail.split_at(tail.find('>').map_or(tail.len(), |i| i + 1));
        script = tag.starts_with("<script");
        out.push_str(tag);
        rest = tail;
    }
    out
}

/// « 2026-12-20 » devient « 20 décembre ». Une date impossible casse la construction.
fn french_date(iso: &str) -> Result<String, minijinja::Error> {
    const MONTHS: [&str; 12] = [
        "janvier",
        "février",
        "mars",
        "avril",
        "mai",
        "juin",
        "juillet",
        "août",
        "septembre",
        "octobre",
        "novembre",
        "décembre",
    ];
    match iso.parse() {
        Ok(toml::value::Datetime {
            date: Some(date),
            time: None,
            offset: None,
        }) => {
            let ordinal = if date.day == 1 { "er" } else { "" };
            let month = MONTHS[usize::from(date.month) - 1];
            Ok(format!("{}{ordinal} {month}", date.day))
        }
        _ => Err(minijinja::Error::new(
            minijinja::ErrorKind::InvalidOperation,
            format!("date « {iso} » : écrire année-mois-jour, par exemple 2026-12-20"),
        )),
    }
}

/// Attributs `width` et `height` d'une image, pour que la page ne saute pas au chargement.
fn dimensions(name: String) -> Result<Value, minijinja::Error> {
    let size = imagesize::size(format!("static/img/{name}")).map_err(|e| {
        minijinja::Error::new(
            minijinja::ErrorKind::InvalidOperation,
            format!("static/img/{name} : {e}"),
        )
    })?;
    Ok(Value::from_safe_string(format!(
        "width=\"{}\" height=\"{}\"",
        size.width, size.height
    )))
}

/// Attributs `srcset` et `sizes` quand une grande version existe dans `static/img/grand/` :
/// le navigateur choisit alors la photo adaptée à l'écran.
fn srcset(base: &str, name: &str, sizes: &str) -> Value {
    let width = |path: &str| imagesize::size(format!("static/img/{path}")).map(|s| s.width);
    let large = format!("grand/{name}");
    match (width(name), width(&large)) {
        (Ok(small_w), Ok(large_w)) => Value::from_safe_string(format!(
            " srcset=\"{base}/img/{name} {small_w}w, {base}/img/{large} {large_w}w\" sizes=\"{sizes}\""
        )),
        _ => Value::from(""),
    }
}

/// Encode tout sauf les caractères non réservés (RFC 3986), pour les liens sms: et mailto:.
fn percent_encode(s: String) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Refuse de publier si un lien ou une image interne pointe dans le vide.
fn check_links(out: &Path, base: &str) -> Result<()> {
    let mut files = Vec::new();
    list_files(out, "html", &mut files)?;
    let mut broken = Vec::new();
    for file in &files {
        let html = fs::read_to_string(file)?;
        for attr in ["href=\"", "src=\"", "popovertarget=\""] {
            for chunk in html.split(attr).skip(1) {
                let link = chunk.split('"').next().unwrap_or_default();
                let anchor = if attr.starts_with("popover") {
                    Some(link)
                } else {
                    link.strip_prefix('#')
                };
                let target = if let Some(id) = anchor {
                    if id.is_empty() || html.contains(&format!("id=\"{id}\"")) {
                        continue;
                    }
                    None
                } else if link.starts_with('/') {
                    link.strip_prefix(base)
                        .map(|p| p.split(['#', '?']).next().unwrap_or_default())
                } else {
                    continue; // lien externe, mailto:, tel:, sms:
                };
                let ok = target.is_some_and(|p| {
                    let path = out.join(p.trim_start_matches('/'));
                    if p.ends_with('/') {
                        path.join("index.html").is_file()
                    } else {
                        path.is_file()
                    }
                });
                if !ok {
                    broken.push(format!("{} -> {link}", file.display()));
                }
            }
        }
    }
    if !broken.is_empty() {
        bail!("liens internes cassés :\n{}", broken.join("\n"));
    }
    println!("{} pages, aucun lien interne cassé", files.len());
    Ok(())
}

fn list_files(dir: &Path, extension: &str, files: &mut Vec<PathBuf>) -> Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            list_files(&path, extension, files)?;
        } else if path.extension().is_some_and(|e| e == extension) {
            files.push(path);
        }
    }
    Ok(())
}

fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

fn read(path: &str) -> Result<String> {
    fs::read_to_string(path).with_context(|| path.to_owned())
}

fn write(path: &str, content: &str) -> Result<()> {
    if let Some(dir) = Path::new(path).parent() {
        fs::create_dir_all(dir)?;
    }
    fs::write(path, content).with_context(|| path.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn insecables_dans_le_texte_seulement() {
        assert_eq!(
            french_spacing("<a title=\"a ?\">« Oui ? »</a><script>a ? b : c</script> fin !"),
            "<a title=\"a ?\">«\u{a0}Oui\u{a0}?\u{a0}»</a><script>a ? b : c</script> fin\u{a0}!"
        );
    }

    #[test]
    fn dates_en_francais() {
        assert_eq!(french_date("2026-12-20").unwrap(), "20 décembre");
        assert_eq!(french_date("2027-08-01").unwrap(), "1er août");
        for wrong in [
            "2027-02-29",
            "2026-13-01",
            "20.12.2026",
            "2026-12-20T19:00:00",
        ] {
            assert!(french_date(wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn empreinte_des_styles_et_scripts_seulement() {
        let code = Code {
            paths: vec!["/lin/scene.js".into(), "/style.css".into()],
            version: "1f".into(),
        };
        assert_eq!(code.versioned("/style.css"), "/style.css?v=1f");
        assert_eq!(code.versioned("/cours/"), "/cours/");
        assert_eq!(
            code.import_map("/aylou.ch"),
            "<script type=\"importmap\">{\"imports\":{\"/aylou.ch/lin/scene.js\":\"/aylou.ch/lin/scene.js?v=1f\"}}</script>"
        );
    }

    #[test]
    fn encodage_des_liens() {
        assert_eq!(percent_encode("é [a]".into()), "%C3%A9%20%5Ba%5D");
    }
}
