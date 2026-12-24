use serde_json::{Map, Value};

pub fn esc(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(c),
        }
    }
    out
}

fn text(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

fn safe_token(v: &str) -> String {
    if !v.is_empty()
        && v.chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        v.to_string()
    } else {
        String::new()
    }
}

fn safe_color(v: &str) -> String {
    let v = v.trim();
    let ok = v.starts_with('#')
        && (v.len() == 4 || v.len() == 5 || v.len() == 7 || v.len() == 9)
        && v[1..].chars().all(|c| c.is_ascii_hexdigit());
    if ok { v.to_string() } else { String::new() }
}

fn escape_json(v: &Value) -> String {
    serde_json::to_string(v)
        .unwrap_or_else(|_| "null".into())
        .replace('<', "\\u003c")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029")
}

fn escape_style(v: &str) -> String {
    let lower = v.to_ascii_lowercase();
    let mut out = String::with_capacity(v.len());
    let mut i = 0;
    while i < v.len() {
        if let Some(offset) = lower[i..].find("</style") {
            let start = i + offset;
            out.push_str(&v[i..start]);
            out.push_str("<\\/style");
            i = start + "</style".len();
        } else {
            out.push_str(&v[i..]);
            break;
        }
    }
    out
}

pub fn render_document(
    boot: &Value,
    scope: &Value,
    html: Option<&str>,
    head_html: Option<&str>,
    ssr: bool,
) -> String {
    let site = boot.get("site").cloned().unwrap_or(Value::Null);
    let page = boot.get("page").cloned().unwrap_or(Value::Null);
    let theme = boot.get("theme").cloned().unwrap_or(Value::Null);
    let options = boot.get("options").cloned().unwrap_or(Value::Null);
    let assets = boot.get("themeAssets").cloned().unwrap_or(Value::Null);
    let theme_id = text(boot.get("themeId")).if_empty(|| "default".to_string());
    let version = text(assets.get("version")).if_empty(|| {
        text(boot.get("themeMeta").and_then(|m| m.get("version"))).if_empty(|| "1".into())
    });

    let brand = text(theme.get("seoSiteName"))
        .if_empty(|| text(site.get("name")).if_empty(|| "lill".into()));
    let page_title = text(page.get("title"));
    let title = if text(page.get("type")) == "index" || page_title.is_empty() {
        brand.clone()
    } else {
        format!("{} - {}", page_title, brand)
    };
    let description = text(theme.get("seoSiteDesc")).if_empty(|| text(site.get("description")));
    let keywords = text(theme.get("seoSiteKeywords"))
        .if_empty(|| text(site.get("keywords")))
        .if_empty(|| text(options.get("site_keywords")))
        .if_empty(|| text(options.get("keywords")));
    let favicon = text(theme.get("faviconUrl")).if_empty(|| "/favicon.svg".into());
    let cache_version: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '_' || *c == '-')
        .collect();
    let cache_version = if cache_version.is_empty() {
        "1".into()
    } else {
        cache_version
    };
    let style_on = assets
        .get("style")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let script_on = assets
        .get("script")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let theme_css = if style_on {
        format!(
            "<link rel=\"stylesheet\" href=\"/themes/{}/style.css?v={}\">",
            esc(&theme_id),
            esc(&cache_version)
        )
    } else {
        String::new()
    };
    let theme_js = if ssr && script_on {
        format!(
            "<script src=\"/themes/{}/theme.js?v={}\"></script>",
            esc(&theme_id),
            esc(&cache_version)
        )
    } else {
        String::new()
    };
    let custom_css = text(theme.get("custom_css"));
    let custom_css_tag = if custom_css.is_empty() {
        String::new()
    } else {
        format!(
            "<style id=\"lill-theme-custom-css\">{}</style>",
            escape_style(&custom_css)
        )
    };
    let color = safe_color(&text(theme.get("color")));
    let mut classes = Vec::new();
    let layout = safe_token(&text(theme.get("layout")));
    if !layout.is_empty() {
        classes.push(format!("layout-{}", layout));
    }
    let width = safe_token(&text(theme.get("content_width")));
    if !width.is_empty() {
        classes.push(format!("width-{}", width));
    }
    let body_classes = classes.join(" ");
    let extra_head = format!("{}{}", head_html.unwrap_or(""), text(boot.get("head_html")));
    let body_markup =
        html.unwrap_or("<div class=\"lill-loading\"><span class=\"lill-spinner\"></span></div>");
    let ssr_data = if ssr {
        format!(
            "<script>window.__LILL_SSR__={};</script>",
            escape_json(&serde_json::json!({"scope": scope}))
        )
    } else {
        String::new()
    };
    let page_type = text(page.get("type")).if_empty(|| "index".into());
    let year_char = text(site.get("year"));

    let mut out = String::new();
    out.push_str("<!DOCTYPE html>\n");
    out.push_str(&format!(
        "<html lang=\"zh-CN\"{}>\n",
        if color.is_empty() {
            String::new()
        } else {
            format!(" style=\"--primary:{}\"", esc(&color))
        }
    ));
    out.push_str("<head>\n  <meta charset=\"UTF-8\">\n  <meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n");
    if !description.is_empty() {
        out.push_str(&format!(
            "  <meta name=\"description\" content=\"{}\">\n",
            esc(&description)
        ));
    }
    if !keywords.is_empty() {
        out.push_str(&format!(
            "  <meta name=\"keywords\" content=\"{}\">\n",
            esc(&keywords)
        ));
    }
    out.push_str("  <script>try{if(localStorage.getItem(\"lill_dark\")===\"1\")document.documentElement.classList.add(\"lill-dark\");}catch(e){}</script>\n");
    out.push_str(&format!("  <title>{}</title>\n", esc(&title)));
    out.push_str(&format!(
        "  <link rel=\"icon\" type=\"image/svg+xml\" href=\"{}\">\n",
        esc(&favicon)
    ));
    out.push_str("  <link rel=\"alternate\" type=\"application/rss+xml\" title=\"RSS\" href=\"/feed.xml\">\n");
    out.push_str(&format!(
        "  <meta property=\"og:site_name\" content=\"{}\">\n",
        esc(&brand)
    ));
    out.push_str(&format!(
        "  <meta property=\"og:title\" content=\"{}\">\n",
        esc(&title)
    ));
    if !description.is_empty() {
        out.push_str(&format!(
            "  <meta property=\"og:description\" content=\"{}\">\n",
            esc(&description)
        ));
    }
    out.push_str(&format!(
        "  <meta property=\"og:type\" content=\"{}\">\n",
        if page_type == "post" {
            "article"
        } else {
            "website"
        }
    ));
    out.push_str(&format!(
        "  <meta property=\"og:image\" content=\"{}\">\n",
        esc(&text(theme.get("ogImage")).if_empty(|| "/logo.svg".into()))
    ));
    out.push_str("  <meta name=\"twitter:card\" content=\"summary_large_image\">\n");
    out.push_str(&format!(
        "  <meta name=\"twitter:title\" content=\"{}\">\n",
        esc(&title)
    ));
    if !description.is_empty() {
        out.push_str(&format!(
            "  <meta name=\"twitter:description\" content=\"{}\">\n",
            esc(&description)
        ));
    }
    if !theme_css.is_empty() {
        out.push_str(&format!("  {}\n", theme_css));
    }
    if !custom_css_tag.is_empty() {
        out.push_str(&format!("  {}\n", custom_css_tag));
    }
    if !extra_head.is_empty() {
        out.push_str(&extra_head);
        out.push('\n');
    }
    out.push_str("  <style>.lill-loading{display:flex;align-items:center;justify-content:center;min-height:60vh}.lill-spinner{width:28px;height:28px;border:3px solid #e2e8f0;border-top-color:#4f46e5;border-radius:50%;animation:lill-spin .7s linear infinite;display:inline-block}@keyframes lill-spin{to{transform:rotate(360deg)}}</style>\n");
    out.push_str("</head>\n");
    out.push_str(&format!(
        "<body{}>\n",
        if body_classes.is_empty() {
            String::new()
        } else {
            format!(" class=\"{}\"", body_classes)
        }
    ));
    out.push_str(&format!(
        "  <div id=\"lill-app\" data-page=\"{}\">{}</div>\n",
        esc(&page_type),
        body_markup
    ));
    if !ssr_data.is_empty() {
        out.push_str(&format!("  {}\n", ssr_data));
    }
    out.push_str("  <script src=\"/api.js\"></script>\n  <script src=\"/theme.js\"></script>\n  <script src=\"/moments.js\"></script>\n");
    if !theme_js.is_empty() {
        out.push_str(&format!("  {}\n", theme_js));
    }
    out.push_str("</body>\n</html>\n");
    let _ = year_char;
    out
}

fn extract_attr(tag: &str, name: &str) -> Option<String> {
    let needle = format!("{}=\"", name);
    let start = tag.find(&needle)? + needle.len();
    let rest = &tag[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

fn extract_stylesheets(head: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = head;
    while let Some(pos) = rest.find("<link") {
        let after = &rest[pos + 5..];
        let Some(end) = after.find('>') else {
            break;
        };
        let tag = &after[..end];
        if tag.contains("rel=\"stylesheet\"") {
            if let Some(href) = extract_attr(tag, "href") {
                out.push(href);
            }
        }
        rest = &after[end + 1..];
    }
    out
}

/// PJAX 导航载荷：服务端只返回页面片段与元信息，客户端复用已加载的持久壳层。
pub fn render_pjax_payload(
    boot: &Value,
    scope: &Map<String, Value>,
    html: Option<&str>,
    head_html: Option<&str>,
    ssr: bool,
) -> Value {
    let site = boot.get("site").cloned().unwrap_or(Value::Null);
    let page = boot.get("page").cloned().unwrap_or(Value::Null);
    let theme = boot.get("theme").cloned().unwrap_or(Value::Null);
    let options = boot.get("options").cloned().unwrap_or(Value::Null);
    let assets = boot.get("themeAssets").cloned().unwrap_or(Value::Null);
    let theme_id = text(boot.get("themeId")).if_empty(|| "default".to_string());
    let version = text(assets.get("version")).if_empty(|| {
        text(boot.get("themeMeta").and_then(|m| m.get("version"))).if_empty(|| "1".into())
    });
    let brand = text(theme.get("seoSiteName"))
        .if_empty(|| text(site.get("name")).if_empty(|| "lill".into()));
    let page_title = text(page.get("title"));
    let page_type = text(page.get("type")).if_empty(|| "index".into());
    let is_home = page_type == "index";
    let title = if is_home || page_title.is_empty() {
        brand.clone()
    } else {
        format!("{} - {}", page_title, brand)
    };
    let description = text(theme.get("seoSiteDesc"))
        .if_empty(|| text(site.get("description")))
        .if_empty(|| text(options.get("site_description")));
    let keywords = text(theme.get("seoSiteKeywords"))
        .if_empty(|| text(site.get("keywords")))
        .if_empty(|| text(options.get("site_keywords")))
        .if_empty(|| text(options.get("keywords")));
    let favicon = text(theme.get("faviconUrl")).if_empty(|| "/favicon.svg".into());
    let og_image = text(theme.get("ogImage")).if_empty(|| "/logo.svg".into());
    let cache_version: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '_' || *c == '-')
        .collect();
    let cache_version = if cache_version.is_empty() {
        "1".into()
    } else {
        cache_version
    };
    let style_on = assets
        .get("style")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let mut styles = Vec::new();
    if style_on {
        styles.push(format!(
            "/themes/{}/style.css?v={}",
            theme_id, cache_version
        ));
    }
    if let Some(head) = head_html {
        for href in extract_stylesheets(head) {
            if !styles.contains(&href) {
                styles.push(href);
            }
        }
    }
    let template = boot
        .pointer("/data/pageTemplate")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let slug = text(page.get("slug"));
    let og_type = if page_type == "post" {
        "article"
    } else {
        "website"
    };
    let scope_val = serde_json::to_value(scope).unwrap_or(Value::Null);
    serde_json::json!({
        "pjax": 1,
        "ssr": ssr,
        "home": is_home,
        "pageType": page_type,
        "template": template,
        "slug": slug,
        "title": title,
        "description": description,
        "keywords": keywords,
        "favicon": favicon,
        "ogType": og_type,
        "ogImage": og_image,
        "siteName": brand,
        "styles": styles,
        "html": html.unwrap_or(""),
        "scope": scope_val,
    })
}

pub fn render_error_page(status: u16, message: &str) -> String {
    format!(
        "<!DOCTYPE html>\n<html lang=\"zh-CN\"><head><meta charset=\"UTF-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\"><title>{status} - lill</title><style>body{{font-family:system-ui,-apple-system,\"Segoe UI\",sans-serif;color:#334155;max-width:560px;margin:80px auto;padding:0 20px;text-align:center}}h1{{font-size:22px}}p{{color:#64748b}}</style></head><body><h1>{status}</h1><p>{}</p><p><a href=\"/\">返回首页</a></p></body></html>",
        esc(message)
    )
}

trait IfEmpty {
    fn if_empty(self, f: impl FnOnce() -> String) -> String;
}
impl IfEmpty for String {
    fn if_empty(self, f: impl FnOnce() -> String) -> String {
        if self.is_empty() { f() } else { self }
    }
}
