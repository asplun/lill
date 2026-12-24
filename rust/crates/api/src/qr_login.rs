//! 音乐平台扫码登录（移植自 OpenMusic-Meting-API 的 QR 登录流程）。
//! 支持网易云、QQ 音乐、酷狗（概念版/正版）、汽水音乐；登录成功后直接写入当前主题配置。

use crate::helpers::{err, ok, parse_body, require_role};
use crate::qishui_cdp::QishuiBrowser;
use aes::cipher::{BlockDecrypt, BlockEncrypt, KeyInit, generic_array::GenericArray};
use aes::{Aes128, Aes256};
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode};
use axum::response::Json;
use base64::Engine as _;
use futures_util::{SinkExt, StreamExt};
use lill_core::db::AppCtx;
use md5::{Digest as Md5Digest, Md5};
use num_bigint::BigUint;
use qrcode::{EcLevel, QrCode};
use rand::Rng as _;
use rsa::pkcs8::DecodePublicKey;
use rsa::{Pkcs1v15Encrypt, RsaPublicKey};
use rusqlite::OptionalExtension;
use serde_json::{Value, json};
use sha1::Sha1;
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;

type ApiResult = Result<Json<Value>, (StatusCode, Json<Value>)>;

static QR_CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

struct Stored {
    platform: &'static str,
    expires: Instant,
    session: Session,
}

#[derive(Clone)]
enum Session {
    Netease(Arc<tokio::sync::Mutex<NeteaseSession>>),
    Kugou(Arc<tokio::sync::Mutex<KugouSession>>),
    #[allow(dead_code)]
    Tencent(Arc<tokio::sync::Mutex<TencentSession>>),
    #[allow(dead_code)]
    Qishui(Arc<tokio::sync::Mutex<QishuiSession>>),
}

static SESSIONS: LazyLock<Mutex<HashMap<String, Arc<Stored>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

/* ============================ 公共工具 ============================ */

fn md5_hex(input: &[u8]) -> String {
    let mut h = Md5::new();
    h.update(input);
    hex::encode(h.finalize())
}

fn rand_hex(bytes: usize) -> String {
    use rand::RngCore;
    let mut buf = vec![0u8; bytes];
    rand::rng().fill_bytes(&mut buf);
    hex::encode(buf)
}

fn qr_data_url(content: &str) -> String {
    match QrCode::with_error_correction_level(content.as_bytes(), EcLevel::M) {
        Ok(code) => {
            let svg = code
                .render::<qrcode::render::svg::Color>()
                .min_dimensions(360, 360)
                .quiet_zone(true)
                .build();
            format!(
                "data:image/svg+xml;base64,{}",
                base64::engine::general_purpose::STANDARD.encode(svg.as_bytes())
            )
        }
        Err(_) => String::new(),
    }
}

fn parse_set_cookies(headers: &reqwest::header::HeaderMap) -> Vec<String> {
    headers
        .get_all("set-cookie")
        .iter()
        .filter_map(|v| v.to_str().ok())
        .filter_map(|raw| {
            let pair = raw.split(';').next()?.trim();
            if pair.contains('=') {
                Some(pair.to_string())
            } else {
                None
            }
        })
        .collect()
}

fn merge_cookie_pairs(current: &str, incoming: &[String]) -> String {
    let mut order: Vec<String> = Vec::new();
    let mut map: HashMap<String, String> = HashMap::new();
    let mut add = |raw: &str| {
        for part in raw.split(';') {
            let part = part.trim();
            if let Some((name, _)) = part.split_once('=') {
                let name = name.trim();
                if name.is_empty() {
                    continue;
                }
                if !map.contains_key(name) {
                    order.push(name.to_string());
                }
                map.insert(name.to_string(), part.to_string());
            }
        }
    };
    add(current);
    for item in incoming {
        add(item);
    }
    order
        .iter()
        .filter_map(|k| map.get(k).cloned())
        .collect::<Vec<_>>()
        .join("; ")
}

fn cookie_has_login(cookie: &str, names: &[&str]) -> bool {
    cookie.split(';').any(|part| {
        let name = part.trim().split('=').next().unwrap_or("").trim();
        names.iter().any(|n| n.eq_ignore_ascii_case(name)) && part.contains('=')
    })
}

fn qr_svg_data_url(content: &str) -> String {
    qr_data_url(content)
}

fn cookie_key_for(platform: &str) -> Option<&'static str> {
    match platform {
        "netease" => Some("musicCookieNetease"),
        "tencent" => Some("musicCookieTencent"),
        "kugou" => Some("musicCookieKugou"),
        "qishui" => Some("musicCookieQishui"),
        _ => None,
    }
}

fn save_theme_cookie(ctx: &AppCtx, platform: &str, cookie: &str) -> Result<(), String> {
    let key = cookie_key_for(platform).ok_or_else(|| "不支持的平台".to_string())?;
    let cookie = cookie.trim();
    if cookie.is_empty() {
        return Err("登录凭据为空".into());
    }
    let conn = ctx.conn();
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT theme_id, COALESCE(config,'{}') FROM themes WHERE active=1 LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .ok()
        .flatten();
    let Some((theme_id, raw)) = row else {
        return Err("未找到当前启用的主题".into());
    };
    let mut cfg: Value = serde_json::from_str(&raw).unwrap_or_else(|_| json!({}));
    if !cfg.is_object() {
        cfg = json!({});
    }
    cfg.as_object_mut()
        .unwrap()
        .insert(key.to_string(), json!(cookie));
    conn.execute(
        "UPDATE themes SET config=?1 WHERE theme_id=?2",
        [cfg.to_string(), theme_id],
    )
    .map_err(|e| format!("保存主题配置失败: {e}"))?;
    drop(conn);
    ctx.bump_render_version();
    Ok(())
}

fn prune_sessions() {
    let now = Instant::now();
    let mut guard = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    let removed: Vec<Arc<Stored>> = {
        let mut keys = Vec::new();
        for (k, v) in guard.iter() {
            if v.expires <= now {
                keys.push(k.clone());
            }
        }
        keys.into_iter().filter_map(|k| guard.remove(&k)).collect()
    };
    drop(guard);
    for stored in removed {
        if let Session::Qishui(s) = &stored.session {
            let s = s.clone();
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn(async move {
                    s.lock().await.close();
                });
            } else if let Ok(mut guard) = s.try_lock() {
                guard.close();
            }
        }
    }
}

fn store_session(key: String, platform: &'static str, ttl: Duration, session: Session) {
    prune_sessions();
    let mut guard = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    guard.insert(
        key,
        Arc::new(Stored {
            platform,
            expires: Instant::now() + ttl,
            session,
        }),
    );
}

fn get_session(key: &str, platform: &str) -> Option<Arc<Stored>> {
    prune_sessions();
    let guard = SESSIONS.lock().unwrap_or_else(|e| e.into_inner());
    let stored = guard.get(key)?.clone();
    if stored.platform != platform {
        return None;
    }
    Some(stored)
}

/* ============================ 网易云扫码 ============================ */

const NE_UA: &str = "Mozilla/5.0 (Windows NT 10.0; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Safari/537.36 Chrome/91.0.4472.164 NeteaseMusicDesktop/3.1.30.203753";

struct NeteaseSession {
    cookies: String,
    confirmed: Option<Value>,
}

async fn netease_post<'a>(
    path: &str,
    body: String,
    cookies: &str,
) -> Result<(Value, Vec<String>, reqwest::StatusCode), String> {
    let mut req = QR_CLIENT
        .post(format!("https://music.163.com{path}"))
        .header("User-Agent", NE_UA)
        .header("Accept", "application/json, text/plain, */*")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Referer", "https://music.163.com/")
        .header("Origin", "https://music.163.com")
        .body(body);
    if !cookies.is_empty() {
        req = req.header("Cookie", cookies);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("网易云接口请求失败: {e}"))?;
    let status = resp.status();
    let set_cookies = parse_set_cookies(resp.headers());
    let text = resp
        .text()
        .await
        .map_err(|e| format!("网易云响应读取失败: {e}"))?;
    let value: Value = serde_json::from_str(&text).unwrap_or_else(|_| json!({}));
    Ok((value, set_cookies, status))
}

async fn create_netease() -> Result<(String, Session, Duration), String> {
    let mut cookies = merge_cookie_pairs(
        "",
        &[
            "__remember_me=true".to_string(),
            format!("_ntes_nuid={}", rand_hex(16)),
            format!("NMTID={}", rand_hex(16)),
            "os=pc".to_string(),
            "appver=3.1.30.203753".to_string(),
        ],
    );
    let (body, set_cookies, _) = netease_post(
        "/api/login/qrcode/unikey",
        "type=3&csrf_token=".into(),
        &cookies,
    )
    .await?;
    cookies = merge_cookie_pairs(&cookies, &set_cookies);
    let unikey = body
        .get("unikey")
        .and_then(|v| v.as_str())
        .or_else(|| body.pointer("/data/unikey").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    if unikey.is_empty() {
        let msg = body
            .get("message")
            .and_then(|v| v.as_str())
            .or_else(|| body.get("msg").and_then(|v| v.as_str()))
            .unwrap_or("获取网易云二维码失败");
        return Err(msg.to_string());
    }
    let session = NeteaseSession {
        cookies,
        confirmed: None,
    };
    Ok((
        unikey,
        Session::Netease(Arc::new(tokio::sync::Mutex::new(session))),
        Duration::from_secs(600),
    ))
}

async fn check_netease(stored: &Stored, key: &str) -> Result<Value, String> {
    let Session::Netease(arc) = &stored.session else {
        return Err("会话类型错误".into());
    };
    let mut sess = arc.lock().await;
    if let Some(done) = &sess.confirmed {
        return Ok(done.clone());
    }
    let body = format!("key={key}&type=3");
    let (payload, set_cookies, _) =
        netease_post("/api/login/qrcode/client/login", body, &sess.cookies).await?;
    sess.cookies = merge_cookie_pairs(&sess.cookies, &set_cookies);
    let code = payload.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    let scanned = json!({
        "status": "scanned",
        "message": "已扫码，请在手机上确认",
        "code": code,
        "nickname": payload.get("nickname").and_then(|v| v.as_str()).unwrap_or(""),
        "avatarUrl": payload.get("avatarUrl").and_then(|v| v.as_str()).unwrap_or(""),
    });
    match code {
        800 => Ok(json!({"status": "expired", "message": "二维码已过期，请刷新", "code": code})),
        803 => {
            let from_body = payload.get("cookie").and_then(|v| v.as_str()).unwrap_or("");
            let mut cookie = if !from_body.is_empty() {
                merge_cookie_pairs(from_body, &[])
            } else {
                sess.cookies.clone()
            };
            cookie = merge_cookie_pairs(&cookie, &set_cookies);
            if !cookie_has_login(&cookie, &["MUSIC_U"]) {
                return Ok(
                    json!({"status": "error", "message": "登录成功但未拿到有效 Cookie，请重试", "code": code}),
                );
            }
            save_theme_cookie(&stored_ctx(), "netease", &cookie)?;
            spawn_validate(stored_ctx(), "netease");
            let result = json!({
                "status": "confirmed",
                "message": "登录成功，已保存网易云 Cookie",
                "code": code,
                "saved": true,
                "nickname": payload.get("nickname").and_then(|v| v.as_str()).unwrap_or(""),
                "avatarUrl": payload.get("avatarUrl").and_then(|v| v.as_str()).unwrap_or(""),
            });
            sess.confirmed = Some(result.clone());
            Ok(result)
        }
        802 => Ok(scanned),
        8821 | -462 => Ok(json!({
            "status": "error",
            "message": payload.get("message").and_then(|v| v.as_str()).unwrap_or("网易云触发安全验证，请刷新二维码后重试"),
            "code": code,
        })),
        801 => Ok(json!({"status": "waiting", "message": "等待扫码", "code": code})),
        _ => Ok(json!({
            "status": "waiting",
            "message": payload.get("message").and_then(|v| v.as_str()).unwrap_or("等待扫码"),
            "code": code,
        })),
    }
}

/* ============================ 酷狗扫码 ============================ */

const KG_WEB_SIGN_SALT: &str = "NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt";
const KG_SRC_APP_ID: i64 = 2919;
const KG_DEFAULT_MAC: &str = "02:00:00:00:00:00";

#[derive(Clone, Copy)]
struct KugouProfile {
    name: &'static str,
    appid: i64,
    clientver: i64,
}

fn kugou_profile(edition: Option<&str>) -> KugouProfile {
    match edition.unwrap_or("lite").to_ascii_lowercase().as_str() {
        "standard" | "default" | "full" => KugouProfile {
            name: "standard",
            appid: 1005,
            clientver: 20489,
        },
        _ => KugouProfile {
            name: "lite",
            appid: 3116,
            clientver: 11440,
        },
    }
}

struct KugouDevice {
    guid: String,
    mid: String,
    dev: String,
    mac: String,
}

struct KugouSession {
    profile: KugouProfile,
    device: KugouDevice,
    cookie: String,
    expires_at: Instant,
    confirmed: Option<Value>,
}

fn kugou_device() -> KugouDevice {
    let uuid = uuid::Uuid::new_v4().to_string();
    let guid = md5_hex(uuid.as_bytes());
    let mid_hex = md5_hex(guid.as_bytes());
    let mid = u128::from_str_radix(&mid_hex, 16)
        .map(|v| v.to_string())
        .unwrap_or_else(|_| "0".into());
    let dev = uuid
        .replace('-', "")
        .chars()
        .take(10)
        .collect::<String>()
        .to_ascii_uppercase();
    KugouDevice {
        guid,
        mid,
        dev,
        mac: KG_DEFAULT_MAC.into(),
    }
}

fn kugou_device_cookie(device: &KugouDevice) -> String {
    format!(
        "KUGOU_API_GUID={}; KUGOU_API_MID={}; KUGOU_API_DEV={}; KUGOU_API_MAC={}; dfid=-",
        device.guid, device.mid, device.dev, device.mac
    )
}

fn kugou_build_params(extra: &[(&str, String)], profile: KugouProfile) -> Vec<(String, String)> {
    let now = chrono::Utc::now().timestamp();
    let mut params: Vec<(String, String)> = vec![
        ("appid".into(), profile.appid.to_string()),
        ("clientver".into(), profile.clientver.to_string()),
        ("clienttime".into(), now.to_string()),
        ("dfid".into(), "-".into()),
        ("mid".into(), "0".into()),
        ("uuid".into(), "-".into()),
    ];
    for (k, v) in extra {
        if let Some(p) = params.iter_mut().find(|(pk, _)| pk == k) {
            p.1 = v.clone();
        } else {
            params.push(((*k).into(), v.clone()));
        }
    }
    let mut sorted = params.clone();
    sorted.sort_by(|a, b| a.0.cmp(&b.0));
    let joined = sorted
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("");
    let sig = md5_hex(format!("{KG_WEB_SIGN_SALT}{joined}{KG_WEB_SIGN_SALT}").as_bytes());
    params.push(("signature".into(), sig));
    params
}

async fn kugou_qr_request(
    path: &str,
    params: Vec<(String, String)>,
    cookie: &str,
) -> Result<Value, String> {
    let query = params
        .iter()
        .map(|(k, v)| format!("{}={}", k, urlencode(v)))
        .collect::<Vec<_>>()
        .join("&");
    let url = format!("https://login-user.kugou.com{path}?{query}");
    let mut req = QR_CLIENT
        .get(url)
        .header("Accept", "application/json, text/plain, */*")
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/122 Safari/537.36",
        )
        .header("Referer", "https://h5.kugou.com/")
        .header("Origin", "https://h5.kugou.com");
    if !cookie.is_empty() {
        req = req.header("Cookie", cookie);
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("酷狗扫码接口请求失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("酷狗扫码接口返回 {}", resp.status().as_u16()));
    }
    resp.json::<Value>()
        .await
        .map_err(|e| format!("酷狗扫码响应无效: {e}"))
}

fn urlencode(s: &str) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            b' ' => out.push_str("%20"),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

async fn create_kugou(edition: Option<&str>) -> Result<(String, Session, Duration), String> {
    let profile = kugou_profile(edition);
    let device = kugou_device();
    let cookie = kugou_device_cookie(&device);
    let qrcode_txt = format!(
        "https://h5.kugou.com/apps/loginQRCode/html/index.html?appid={}&",
        profile.appid
    );
    let params = kugou_build_params(
        &[
            ("appid", "1001".into()),
            ("type", "1".into()),
            ("plat", "4".into()),
            ("qrcode_txt", qrcode_txt),
            ("srcappid", KG_SRC_APP_ID.to_string()),
        ],
        profile,
    );
    let resp = kugou_qr_request("/v2/qrcode", params, &cookie).await?;
    let data = resp.get("data").unwrap_or(&resp);
    let key = data
        .get("qrcode")
        .and_then(|v| v.as_str())
        .or_else(|| data.get("key").and_then(|v| v.as_str()))
        .or_else(|| resp.get("qrcode").and_then(|v| v.as_str()))
        .or_else(|| resp.get("key").and_then(|v| v.as_str()))
        .unwrap_or("")
        .to_string();
    let status = resp.get("status").and_then(|v| v.as_i64()).unwrap_or(1);
    if key.is_empty() || status == 0 {
        let msg = resp
            .get("error")
            .and_then(|v| v.as_str())
            .or_else(|| resp.get("msg").and_then(|v| v.as_str()))
            .unwrap_or("获取酷狗登录二维码失败");
        return Err(msg.to_string());
    }
    let session = KugouSession {
        profile,
        device,
        cookie,
        expires_at: Instant::now() + Duration::from_secs(300),
        confirmed: None,
    };
    Ok((
        key,
        Session::Kugou(Arc::new(tokio::sync::Mutex::new(session))),
        Duration::from_secs(360),
    ))
}

async fn check_kugou(stored: &Stored, key: &str) -> Result<Value, String> {
    let Session::Kugou(arc) = &stored.session else {
        return Err("会话类型错误".into());
    };
    let mut sess = arc.lock().await;
    if let Some(done) = &sess.confirmed {
        return Ok(done.clone());
    }
    if Instant::now() >= sess.expires_at {
        return Ok(
            json!({"status": "expired", "message": "二维码已过期，请刷新", "kugouPlatform": sess.profile.name}),
        );
    }
    let edition_label = if sess.profile.name == "standard" {
        "酷狗正版"
    } else {
        "酷狗概念版"
    };
    let params = kugou_build_params(
        &[
            ("plat", "4".into()),
            ("appid", sess.profile.appid.to_string()),
            ("srcappid", KG_SRC_APP_ID.to_string()),
            ("qrcode", key.to_string()),
            ("dev", sess.device.dev.clone()),
        ],
        sess.profile,
    );
    let resp = kugou_qr_request("/v2/get_userinfo_qrcode", params, &sess.cookie).await?;
    let data = resp.get("data").unwrap_or(&resp);
    let status = data
        .get("status")
        .and_then(|v| v.as_i64())
        .or_else(|| resp.get("status").and_then(|v| v.as_i64()))
        .unwrap_or(1);
    let ts = |v: &Value| -> String {
        match v {
            Value::String(s) => s.trim().to_string(),
            Value::Number(n) => n.to_string(),
            _ => String::new(),
        }
    };
    match status {
        4 => {
            let token = ts(data.get("token").unwrap_or(&Value::Null));
            let userid = {
                let a = ts(data.get("userid").unwrap_or(&Value::Null));
                if a.is_empty() {
                    ts(data.get("user_id").unwrap_or(&Value::Null))
                } else {
                    a
                }
            };
            if token.is_empty() || userid.is_empty() {
                return Ok(
                    json!({"status": "error", "message": "酷狗登录成功但未返回 token 或 userid，请重新扫码"}),
                );
            }
            let values = [
                ("token", token),
                ("userid", userid),
                ("t1", ts(data.get("t1").unwrap_or(&Value::Null))),
                (
                    "vip_token",
                    ts(data.get("vip_token").unwrap_or(&Value::Null)),
                ),
                ("vip_type", ts(data.get("vip_type").unwrap_or(&Value::Null))),
                ("dfid", "-".into()),
                ("KUGOU_API_PLATFORM", sess.profile.name.to_string()),
                ("KUGOU_API_GUID", sess.device.guid.clone()),
                ("KUGOU_API_DEV", sess.device.dev.clone()),
                ("KUGOU_API_MID", sess.device.mid.clone()),
                ("KUGOU_API_MAC", sess.device.mac.clone()),
            ];
            let cookie = values
                .iter()
                .filter(|(_, v)| !v.is_empty())
                .map(|(k, v)| format!("{k}={v}"))
                .collect::<Vec<_>>()
                .join("; ");
            save_theme_cookie(&stored_ctx(), "kugou", &cookie)?;
            spawn_validate(stored_ctx(), "kugou");
            let result = json!({
                "status": "confirmed",
                "message": "登录成功，已保存酷狗 Cookie",
                "saved": true,
                "kugouPlatform": sess.profile.name,
            });
            sess.confirmed = Some(result.clone());
            Ok(result)
        }
        2 => Ok(json!({
            "status": "scanned",
            "message": format!("已扫码，请在酷狗音乐 App 上确认（{edition_label}）"),
            "kugouPlatform": sess.profile.name,
        })),
        0 | 3 => Ok(json!({
            "status": "expired",
            "message": "二维码已过期，请刷新",
            "kugouPlatform": sess.profile.name,
        })),
        _ => Ok(json!({
            "status": "waiting",
            "message": format!("等待酷狗音乐 App 扫码（{edition_label}）"),
            "kugouPlatform": sess.profile.name,
        })),
    }
}

/* ============================ QQ 音乐扫码 ============================ */

const QQ_MOBILE_CT: i64 = 11;
const QQ_MOBILE_CV: i64 = 14090008;
const QQ_QR_CREATE_CV: i64 = 20030508;
const QQ_MUSIC_UA: &str = "QQMusic 14090008(android 10)";
const QQ_WEB_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";
const QIMEI_PUBLIC_KEY_B64: &str = "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDEIxgwoutfwoJxcGQeedgP7FG9qaIuS0qzfR8gWkrkTZKM2iWHn2ajQpBRZjMSoSf6+KJGvar2ORhBfpDXyVtZCKpqLQ+FLkpncClKVIrBwv6PHyUvuCb0rIarmgDnzkfQAqVufEtR64iazGDKatvJ9y6B9NMbHddGSAUmRTCrHQIDAQAB";
const QIMEI_SECRET: &str = "ZdJqM15EeO2zWc08";
const QIMEI_APP_KEY: &str = "0AND0HD6FE4HY80F";
const QIMEI_CHANNEL_ID: &str = "10003505";
const QIMEI_PACKAGE_ID: &str = "com.tencent.qqmusic";

struct QQDevice {
    android_id: String,
    brand: String,
    device: String,
    model: String,
    imei: String,
    release: String,
    sdk: String,
    fingerprint: String,
    proc_version: String,
    guid: String,
    uid: String,
    sid: String,
    qimei: Option<(String, String)>,
}

fn qq_device() -> QQDevice {
    let mut rng = rand::rng();
    let build: u32 = rng.random_range(1_000_000..10_000_000);
    QQDevice {
        android_id: rand_hex(8),
        brand: "Xiaomi".into(),
        device: "sagit".into(),
        model: "MI 6".into(),
        imei: (0..15)
            .map(|_| char::from_digit(rng.random_range(0..10), 10).unwrap())
            .collect(),
        release: "10".into(),
        sdk: "29".into(),
        fingerprint: format!("xiaomi/iarim/sagit:10/eomam.200122.001/{build}:user/release-keys"),
        proc_version: format!(
            "Linux 5.4.0-54-generic-{} (android-build@google.com)",
            rand_hex(4)
        ),
        guid: uuid::Uuid::new_v4().to_string().replace('-', ""),
        uid: String::new(),
        sid: String::new(),
        qimei: None,
    }
}

fn aes128_cbc_pkcs7(key: &[u8], iv: &[u8], data: &[u8]) -> Vec<u8> {
    let cipher = Aes128::new(GenericArray::from_slice(key));
    let mut prev = [0u8; 16];
    prev.copy_from_slice(iv);
    let mut plain = data.to_vec();
    let pad = 16 - (plain.len() % 16);
    plain.extend(std::iter::repeat_n(pad as u8, pad));
    let mut out = Vec::with_capacity(plain.len());
    for chunk in plain.chunks(16) {
        let mut block = GenericArray::clone_from_slice(chunk);
        for i in 0..16 {
            block[i] ^= prev[i];
        }
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(&block);
        prev.copy_from_slice(&block);
    }
    out
}

fn rsa_encrypt_pkcs1(key_b64: &str, data: &[u8]) -> Result<Vec<u8>, String> {
    let der = base64::engine::general_purpose::STANDARD
        .decode(key_b64)
        .map_err(|e| format!("QIMEI 公钥解码失败: {e}"))?;
    let key =
        RsaPublicKey::from_public_key_der(&der).map_err(|e| format!("QIMEI 公钥无效: {e}"))?;
    let mut rng = rsa::rand_core::OsRng;
    key.encrypt(&mut rng, Pkcs1v15Encrypt, data)
        .map_err(|e| format!("QIMEI 设备认证加密失败: {e}"))
}

fn qq_build_beacon_id() -> String {
    let mut rng = rand::rng();
    let month = chrono::Utc::now().format("%Y-%m-01").to_string();
    let first: u32 = rng.random_range(100000..1000000);
    let second: u32 = rng.random_range(100000000..1000000000);
    let dated = [
        1usize, 2, 13, 14, 17, 18, 21, 22, 25, 26, 29, 30, 33, 34, 37, 38,
    ];
    let mut result = String::new();
    for index in 1usize..=40 {
        if dated.contains(&index) {
            result.push_str(&format!("k{index}:{month}{first}.{second}"));
        } else if index == 3 {
            result.push_str("k3:0000000000000000");
        } else if index == 4 {
            result.push_str(&format!("k4:{}", rand_hex(8).replace('0', "1")));
        } else {
            result.push_str(&format!("k{index}:{}", rng.random_range(0..10000)));
        }
        result.push(';');
    }
    result
}

async fn qq_fetch_qimei(dev: &QQDevice) -> Result<(String, String), String> {
    let uptimes = {
        let mut rng = rand::rng();
        (chrono::Utc::now() - chrono::Duration::seconds(rng.random_range(0..14401)))
            .format("%Y-%m-%d %H:%M:%S")
            .to_string()
    };
    let reserved = json!({
        "harmony": "0", "clone": "0", "containe": "",
        "oz": "UhYmelwouA+V2nPWbOvLTgN2/m8jwGB+yUB5v9tysQg=",
        "oo": "Xecjt+9S1+f8Pz2VLSxgpw==", "kelong": "0",
        "uptimes": uptimes,
        "multiUser": "0", "bod": dev.brand, "dv": dev.device,
        "firstLevel": "", "manufact": dev.brand, "name": dev.model,
        "host": "se.infra", "kernel": dev.proc_version,
    });
    let payload = json!({
        "androidId": dev.android_id,
        "platformId": 1,
        "appKey": QIMEI_APP_KEY,
        "appVersion": "14.9.0.8",
        "beaconIdSrc": qq_build_beacon_id(),
        "brand": dev.brand,
        "channelId": QIMEI_CHANNEL_ID,
        "cid": "",
        "imei": dev.imei,
        "imsi": "",
        "mac": "",
        "model": dev.model,
        "networkType": "unknown",
        "oaid": "",
        "osVersion": format!("Android {},level {}", dev.release, dev.sdk),
        "qimei": "",
        "qimei36": "",
        "sdkVersion": "1.2.13.6",
        "targetSdkVersion": "33",
        "audit": "",
        "userId": "{}",
        "packageId": QIMEI_PACKAGE_ID,
        "deviceType": "Phone",
        "sdkName": "",
        "reserved": reserved.to_string(),
    });
    let payload_text = payload.to_string();
    let crypt_key = rand_hex(8);
    let nonce = rand_hex(8);
    let timestamp = chrono::Utc::now().timestamp();
    let encrypted_key = base64::engine::general_purpose::STANDARD.encode(rsa_encrypt_pkcs1(
        QIMEI_PUBLIC_KEY_B64,
        crypt_key.as_bytes(),
    )?);
    let encrypted_payload = base64::engine::general_purpose::STANDARD.encode(aes128_cbc_pkcs7(
        crypt_key.as_bytes(),
        crypt_key.as_bytes(),
        payload_text.as_bytes(),
    ));
    let extra = format!("{{\"appKey\":\"{QIMEI_APP_KEY}\"}}");
    let sign = md5_hex(
        format!(
            "{encrypted_key}{encrypted_payload}{}{nonce}{QIMEI_SECRET}{extra}",
            timestamp * 1000
        )
        .as_bytes(),
    );
    let header_sign =
        md5_hex(format!("qimei_qq_androidpzAuCmaFAaFaHrdakPjLIEqKrGnSOOvH{timestamp}").as_bytes());
    let body = json!({
        "app": 0,
        "os": 1,
        "qimeiParams": {
            "key": encrypted_key,
            "params": encrypted_payload,
            "time": timestamp.to_string(),
            "nonce": nonce,
            "sign": sign,
            "extra": extra,
        }
    });
    let resp = QR_CLIENT
        .post("https://api.tencentmusic.com/tme/trpc/proxy")
        .header("method", "GetQimei")
        .header("service", "trpc.tme_datasvr.qimeiproxy.QimeiProxy")
        .header("appid", "qimei_qq_android")
        .header("sign", header_sign)
        .header("timestamp", timestamp.to_string())
        .header("User-Agent", "QQMusic")
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| format!("QQ 音乐设备认证请求失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("QQ 音乐设备认证失败 ({})", resp.status().as_u16()));
    }
    let result: Value = resp
        .json()
        .await
        .map_err(|e| format!("QQ 音乐设备认证响应无效: {e}"))?;
    let data_text = result.get("data").and_then(|v| v.as_str()).unwrap_or("{}");
    let parsed: Value = serde_json::from_str(data_text).unwrap_or_else(|_| json!({}));
    let data = parsed.get("data").unwrap_or(&Value::Null);
    let q16 = data
        .get("q16")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let q36 = data
        .get("q36")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if q16.is_empty() || q36.is_empty() {
        return Err("QQ 音乐设备认证失败：未返回 QIMEI".into());
    }
    Ok((q16, q36))
}

fn qq_build_comm(dev: &QQDevice, overrides: &Value) -> Value {
    let (q16, q36) = dev.qimei.clone().unwrap_or_default();
    let mut comm = json!({
        "ct": QQ_MOBILE_CT,
        "cv": QQ_MOBILE_CV,
        "v": QQ_MOBILE_CV,
        "chid": QIMEI_CHANNEL_ID,
        "tmeAppID": "qqmusic",
        "QIMEI": q16,
        "QIMEI36": q36,
        "OpenUDID": dev.guid,
        "udid": dev.guid,
        "OpenUDID2": dev.guid,
        "uid": dev.uid,
        "sid": dev.sid,
        "aid": dev.android_id,
        "os_ver": dev.release,
        "phonetype": dev.model,
        "devicelevel": dev.sdk,
        "newdevicelevel": dev.sdk,
        "rom": dev.fingerprint,
    });
    if let Some(o) = overrides.as_object() {
        for (k, v) in o {
            comm[k] = v.clone();
        }
    }
    comm
}

struct TencentState {
    phase: String,
    result: Option<Value>,
}

struct TencentShared {
    device: tokio::sync::Mutex<QQDevice>,
    state: tokio::sync::Mutex<TencentState>,
    init_lock: tokio::sync::Mutex<()>,
}

struct TencentSession {
    qrimg: String,
    shared: Arc<TencentShared>,
    expires_at: Instant,
}

async fn qq_set_state(shared: &TencentShared, phase: &str, result: Value) {
    let mut st = shared.state.lock().await;
    st.phase = phase.to_string();
    st.result = Some(result);
}

async fn qq_ensure_qimei(shared: &TencentShared) -> Result<(), String> {
    let mut dev = shared.device.lock().await;
    if dev.qimei.is_none() {
        let q = qq_fetch_qimei(&dev).await?;
        dev.qimei = Some(q);
    }
    Ok(())
}

fn value_to_string(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        _ => String::new(),
    }
}

async fn qq_post_musicu_raw(
    shared: &TencentShared,
    module: &str,
    method: &str,
    param: Value,
    overrides: Value,
) -> Result<(i64, i64, Value), String> {
    let comm = {
        let dev = shared.device.lock().await;
        qq_build_comm(&dev, &overrides)
    };
    let body = json!({
        "comm": comm,
        "req_0": {"module": module, "method": method, "param": param},
    });
    let resp = QR_CLIENT
        .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
        .header("User-Agent", QQ_MUSIC_UA)
        .header("Content-Type", "application/json")
        .body(body.to_string())
        .send()
        .await
        .map_err(|e| format!("QQ 音乐登录接口请求失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "QQ 音乐登录接口请求失败 ({})",
            resp.status().as_u16()
        ));
    }
    let result: Value = resp
        .json()
        .await
        .map_err(|e| format!("QQ 音乐登录响应无效: {e}"))?;
    let payload = result.get("req_0").cloned().unwrap_or_else(|| json!({}));
    let top_code = result.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    let p_code = payload.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    let data = payload.get("data").cloned().unwrap_or_else(|| json!({}));
    Ok((top_code, p_code, data))
}

async fn qq_post_musicu(
    shared: &TencentShared,
    module: &str,
    method: &str,
    param: Value,
    overrides: Value,
) -> Result<Value, String> {
    let (top_code, p_code, data) =
        qq_post_musicu_raw(shared, module, method, param, overrides).await?;
    if top_code != 0 || p_code != 0 {
        let msg = data
            .get("errMsg")
            .and_then(|v| v.as_str())
            .or_else(|| data.get("errmsg").and_then(|v| v.as_str()))
            .unwrap_or("未知错误");
        return Err(format!(
            "QQ 音乐登录失败: {msg}（错误码 {} / {}）",
            if p_code != 0 { p_code } else { top_code },
            p_code
        ));
    }
    Ok(data)
}

async fn qq_ensure_mobile_session(shared: &TencentShared) -> Result<(), String> {
    {
        let dev = shared.device.lock().await;
        if !dev.uid.is_empty() && !dev.sid.is_empty() {
            return Ok(());
        }
    }
    let _guard = shared.init_lock.lock().await;
    {
        let dev = shared.device.lock().await;
        if !dev.uid.is_empty() && !dev.sid.is_empty() {
            return Ok(());
        }
    }
    qq_ensure_qimei(shared).await?;
    let data = qq_post_musicu(
        shared,
        "music.getSession.session",
        "GetSession",
        json!({"uid": "", "vkey": 0, "caller": 0}),
        json!({}),
    )
    .await?;
    let session = data.get("session").cloned().unwrap_or_else(|| json!({}));
    let uid = value_to_string(session.get("uid"));
    let sid = value_to_string(session.get("sid"));
    if uid.is_empty() || sid.is_empty() {
        return Err("QQ 音乐会话初始化失败".into());
    }
    let mut dev = shared.device.lock().await;
    dev.uid = uid;
    dev.sid = sid;
    Ok(())
}

fn qq_cookie_value(cookies: &Value, name: &str) -> String {
    match cookies.get(name) {
        Some(Value::String(s)) => s.clone(),
        Some(v) => value_to_string(v.get("value")),
        None => String::new(),
    }
}

fn qq_encode_device_cookie(dev: &QQDevice) -> String {
    let (q16, q36) = dev.qimei.clone().unwrap_or_default();
    let value = json!({
        "q16": q16,
        "q36": q36,
        "guid": dev.guid,
        "androidId": dev.android_id,
        "release": dev.release,
        "sdk": dev.sdk,
        "model": dev.model,
        "fingerprint": dev.fingerprint,
    });
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(value.to_string().as_bytes())
}

fn qq_positive_int(v: Option<&Value>) -> i64 {
    match v {
        Some(Value::Number(n)) => n.as_i64().filter(|x| *x > 0).unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse::<i64>().ok().filter(|x| *x > 0).unwrap_or(0),
        _ => 0,
    }
}

async fn qq_confirm_login(
    shared: &TencentShared,
    qrcode_id: &str,
    payload: &Value,
    ctx: &AppCtx,
) -> Result<Value, String> {
    let cookies = payload.get("cookies").cloned().unwrap_or_else(|| json!({}));
    let music_id = qq_cookie_value(&cookies, "qqmusic_uin");
    let token = qq_cookie_value(&cookies, "qqmusic_key");
    let message_qr = qq_cookie_value(&cookies, "qrcode_id");
    if music_id.is_empty() || token.is_empty() {
        return Err("获取登录凭据失败：缺少 QQ 音乐账号信息".into());
    }
    if !message_qr.is_empty() && message_qr != qrcode_id {
        return Err("QQ 音乐二维码会话不匹配，请重新扫码".into());
    }
    let digits: String = music_id.chars().filter(|c| c.is_ascii_digit()).collect();
    let musicid_num: u64 = digits.parse::<u64>().unwrap_or(0);
    let login_params = json!({
        "musicid": musicid_num,
        "qrCodeID": qrcode_id,
        "token": token,
    });
    qq_ensure_mobile_session(shared).await?;
    let data = qq_post_musicu(
        shared,
        "music.login.LoginServer",
        "Login",
        login_params,
        json!({"tmeLoginType": 6}),
    )
    .await?;
    let raw_music_id = {
        let a = value_to_string(data.get("str_musicid"));
        if a.is_empty() {
            value_to_string(data.get("musicid"))
        } else {
            a
        }
    };
    let music_id = raw_music_id.trim().to_string();
    let music_key = value_to_string(data.get("musickey"));
    if music_id.is_empty() || music_key.is_empty() {
        return Err("登录成功但未拿到 qqmusic_key".into());
    }
    let stripped = music_id.strip_prefix('o').unwrap_or(&music_id);
    let numeric_music_id: String = stripped.chars().filter(|c| c.is_ascii_digit()).collect();
    let uin = if music_id.starts_with('o') {
        music_id.clone()
    } else {
        format!("o{music_id}")
    };
    let fallback_login_type = qq_positive_int(cookies.get("tmeLoginType"));
    let fallback_login_type_2 = qq_positive_int(cookies.get("login_type"));
    let key_login_type = if music_key.starts_with("W_X") { 1 } else { 0 };
    let resolved_login_type = {
        let a = qq_positive_int(data.get("loginType"));
        if a > 0 {
            a
        } else if fallback_login_type > 0 {
            fallback_login_type
        } else if key_login_type > 0 {
            key_login_type
        } else if fallback_login_type_2 > 0 {
            fallback_login_type_2
        } else {
            6
        }
    };
    let dev = shared.device.lock().await;
    let device_cookie = qq_encode_device_cookie(&dev);
    drop(dev);
    let values: Vec<(&str, String)> = vec![
        ("login_type", resolved_login_type.to_string()),
        ("tmeLoginMethod", "3".into()),
        ("tmeLoginType", resolved_login_type.to_string()),
        ("uin", uin.clone()),
        ("wxuin", uin),
        ("str_musicid", numeric_music_id),
        ("euin", value_to_string(data.get("encryptUin"))),
        ("unionid", value_to_string(data.get("unionid"))),
        ("qqmusic_key", music_key.clone()),
        ("qm_keyst", music_key.clone()),
        ("p_lskey", music_key),
        ("refresh_key", value_to_string(data.get("refresh_key"))),
        (
            "psrf_qqaccess_token",
            value_to_string(data.get("access_token")),
        ),
        (
            "psrf_qqrefresh_token",
            value_to_string(data.get("refresh_token")),
        ),
        ("psrf_qqopenid", value_to_string(data.get("openid"))),
        (
            "psrf_access_token_expiresAt",
            value_to_string(data.get("expired_at")),
        ),
        (
            "psrf_musickey_createtime",
            value_to_string(data.get("musickeyCreateTime")),
        ),
        ("psrf_qqdevice", device_cookie),
    ];
    let cookie = values
        .iter()
        .filter(|(_, v)| !v.is_empty())
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; ");
    if !cookie_has_login(&cookie, &["qqmusic_key"]) {
        return Err("登录成功但未拿到 qqmusic_key".into());
    }
    save_theme_cookie(ctx, "tencent", &cookie)?;
    spawn_validate(ctx.clone(), "tencent");
    Ok(json!({
        "status": "confirmed",
        "message": "登录成功，已保存 QQ 音乐 Cookie",
        "saved": true,
    }))
}

fn qq_zzc_sign(payload: &str) -> String {
    let digest = Sha1::digest(payload.as_bytes());
    let hash_hex = hex::encode(digest).to_ascii_uppercase();
    let bytes = hash_hex.as_bytes();
    let part1 = [23usize, 14, 6, 36, 16, 7, 19]
        .iter()
        .map(|i| bytes[*i] as char)
        .collect::<String>();
    let part2 = [16usize, 1, 32, 12, 19, 27, 8, 5]
        .iter()
        .map(|i| bytes[*i] as char)
        .collect::<String>();
    let scramble = [
        89u8, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121,
        179,
    ];
    let mut scrambled = Vec::with_capacity(20);
    for (i, value) in scramble.iter().enumerate() {
        let byte = u8::from_str_radix(&hash_hex[i * 2..i * 2 + 2], 16).unwrap_or(0);
        scrambled.push(value ^ byte);
    }
    let middle = base64::engine::general_purpose::STANDARD
        .encode(scrambled)
        .chars()
        .filter(|c| *c != '\\' && *c != '/' && *c != '+' && *c != '=')
        .collect::<String>();
    format!("zzc{part1}{middle}{part2}").to_ascii_lowercase()
}

async fn qq_create_qr() -> Result<(String, String, u64), String> {
    let body = json!({
        "comm": {
            "g_tk": 0, "uin": 0, "format": "json", "inCharset": "utf-8",
            "outCharset": "utf-8", "notice": 0, "platform": "h5", "needNewCode": 1,
            "ct": 23, "cv": 0,
        },
        "req_0": {
            "module": "music.login.LoginServer",
            "method": "CreateQRCode",
            "param": {"tmeAppID": "qqmusic", "ct": QQ_MOBILE_CT, "cv": QQ_QR_CREATE_CV},
        },
    })
    .to_string();
    let sign = qq_zzc_sign(&body);
    let url = format!(
        "https://u.y.qq.com/cgi-bin/musics.fcg?_webcgikey=CreateQRCode&sign={}&_{}",
        urlencode(&sign),
        chrono::Utc::now().timestamp_millis()
    );
    let resp = QR_CLIENT
        .post(url)
        .header(
            "User-Agent",
            format!("QQMusic {QQ_QR_CREATE_CV}(android 14)"),
        )
        .header("Content-Type", "application/json")
        .header("Origin", "https://y.qq.com")
        .header("Referer", "https://y.qq.com/")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("QQ 音乐二维码接口请求失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "QQ 音乐二维码接口请求失败 ({})",
            resp.status().as_u16()
        ));
    }
    let result: Value = resp
        .json()
        .await
        .map_err(|e| format!("QQ 音乐二维码响应无效: {e}"))?;
    let payload = result.get("req_0").cloned().unwrap_or_else(|| json!({}));
    let top_code = result.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    let p_code = payload.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    if top_code != 0 || p_code != 0 {
        return Err(format!(
            "QQ 音乐二维码生成失败（错误码 {}）",
            if p_code != 0 { p_code } else { top_code }
        ));
    }
    let data = payload.get("data").cloned().unwrap_or_else(|| json!({}));
    let qrcode_id = value_to_string(data.get("qrcodeID"));
    let qrimg = value_to_string(data.get("qrcode"));
    if qrcode_id.is_empty() || qrimg.is_empty() {
        return Err("获取 QQ 音乐登录二维码失败".into());
    }
    let expires_in = data
        .get("expiresIn")
        .and_then(|v| v.as_u64())
        .unwrap_or(900)
        .max(60);
    Ok((qrcode_id, qrimg, expires_in))
}

fn mqtt_utf8(s: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(2 + s.len());
    out.extend_from_slice(&(s.len() as u16).to_be_bytes());
    out.extend_from_slice(s.as_bytes());
    out
}

fn mqtt_varint(mut n: usize) -> Vec<u8> {
    let mut out = Vec::new();
    loop {
        let mut byte = (n % 128) as u8;
        n /= 128;
        if n > 0 {
            byte |= 0x80;
        }
        out.push(byte);
        if n == 0 {
            break;
        }
    }
    out
}

fn mqtt_packet(first: u8, body: &[u8]) -> Vec<u8> {
    let mut out = vec![first];
    out.extend(mqtt_varint(body.len()));
    out.extend_from_slice(body);
    out
}

fn mqtt_read_utf8(data: &[u8], pos: &mut usize) -> Option<String> {
    if *pos + 2 > data.len() {
        return None;
    }
    let len = u16::from_be_bytes([data[*pos], data[*pos + 1]]) as usize;
    *pos += 2;
    if *pos + len > data.len() {
        return None;
    }
    let s = String::from_utf8_lossy(&data[*pos..*pos + len]).to_string();
    *pos += len;
    Some(s)
}

fn mqtt_read_varint(data: &[u8], pos: &mut usize) -> Option<usize> {
    let mut multiplier = 1usize;
    let mut value = 0usize;
    loop {
        let byte = *data.get(*pos)?;
        *pos += 1;
        value += ((byte & 0x7f) as usize) * multiplier;
        if byte & 0x80 == 0 {
            return Some(value);
        }
        multiplier *= 128;
        if multiplier > 128 * 128 * 128 * 128 {
            return None;
        }
    }
}

fn mqtt_parse_properties(
    data: &[u8],
    pos: &mut usize,
) -> Option<(HashMap<String, String>, String)> {
    let len = mqtt_read_varint(data, pos)?;
    let end = (*pos + len).min(data.len());
    let mut user: HashMap<String, String> = HashMap::new();
    let mut server_ref = String::new();
    while *pos < end {
        let id = data[*pos];
        *pos += 1;
        match id {
            0x26 => {
                let k = mqtt_read_utf8(data, pos)?;
                let v = mqtt_read_utf8(data, pos)?;
                user.insert(k, v);
            }
            0x1C => server_ref = mqtt_read_utf8(data, pos)?,
            0x03 | 0x08 | 0x12 | 0x15 | 0x1A | 0x1F => {
                let _ = mqtt_read_utf8(data, pos)?;
            }
            0x0B => {
                let _ = mqtt_read_varint(data, pos)?;
            }
            0x09 | 0x16 => {
                if *pos + 2 > data.len() {
                    return None;
                }
                let l = u16::from_be_bytes([data[*pos], data[*pos + 1]]) as usize;
                *pos += 2;
                if *pos + l > data.len() {
                    return None;
                }
                *pos += l;
            }
            0x01 | 0x17 | 0x19 | 0x24 | 0x25 | 0x28 | 0x29 | 0x2A => {
                if *pos + 1 > data.len() {
                    return None;
                }
                *pos += 1;
            }
            0x13 | 0x21 | 0x22 | 0x23 => {
                if *pos + 2 > data.len() {
                    return None;
                }
                *pos += 2;
            }
            0x02 | 0x11 | 0x18 | 0x27 => {
                if *pos + 4 > data.len() {
                    return None;
                }
                *pos += 4;
            }
            _ => return None,
        }
    }
    *pos = end;
    Some((user, server_ref))
}

fn mqtt_take_packet(buf: &mut Vec<u8>) -> Option<Vec<u8>> {
    if buf.len() < 2 {
        return None;
    }
    let mut pos = 1usize;
    let mut multiplier = 1usize;
    let mut remaining = 0usize;
    loop {
        let byte = *buf.get(pos)?;
        pos += 1;
        remaining += ((byte & 0x7f) as usize) * multiplier;
        if byte & 0x80 == 0 {
            break;
        }
        multiplier *= 128;
        if multiplier > 128 * 128 * 128 * 128 {
            return None;
        }
    }
    let total = pos + remaining;
    if buf.len() < total {
        return None;
    }
    let packet = buf[..total].to_vec();
    buf.drain(..total);
    Some(packet)
}

fn qq_mqtt_redirect_path(current_path: &str, reference: &str) -> String {
    let path = current_path.trim_end_matches('/').to_string();
    let reference = reference.trim().trim_matches('/');
    if reference.is_empty() {
        return path;
    }
    let mut parts: Vec<&str> = path.split('/').collect();
    if let Some(last) = parts.last_mut() {
        if last.contains(':') {
            *last = reference;
            return parts.join("/");
        }
    }
    format!("{path}/{reference}")
}

async fn qq_mqtt_handle_publish(
    shared: &TencentShared,
    ctx: &AppCtx,
    qrcode_id: &str,
    packet: &[u8],
) -> Result<bool, String> {
    if packet.len() < 4 {
        return Ok(false);
    }
    let flags = packet[0] & 0x0f;
    let qos = (flags >> 1) & 0x03;
    let mut pos = 1usize;
    let remaining =
        mqtt_read_varint(packet, &mut pos).ok_or_else(|| "MQTT 数据包无效".to_string())?;
    let end = (pos + remaining).min(packet.len());
    let _topic = mqtt_read_utf8(packet, &mut pos).ok_or_else(|| "MQTT 主题无效".to_string())?;
    if qos > 0 {
        pos += 2;
    }
    let (props, _) =
        mqtt_parse_properties(packet, &mut pos).ok_or_else(|| "MQTT 属性无效".to_string())?;
    let payload_bytes = &packet[pos.min(end)..end];
    let event_type = props.get("type").cloned().unwrap_or_default();
    match event_type.as_str() {
        "scanned" => {
            qq_set_state(
                shared,
                "scanned",
                json!({"status": "scanned", "message": "已扫码，请在 QQ 音乐 App 上确认"}),
            )
            .await;
        }
        "canceled" => {
            qq_set_state(
                shared,
                "error",
                json!({"status": "error", "message": "已取消登录，请重新扫码"}),
            )
            .await;
            return Ok(true);
        }
        "timeout" => {
            qq_set_state(
                shared,
                "expired",
                json!({"status": "expired", "message": "二维码已过期，请刷新"}),
            )
            .await;
            return Ok(true);
        }
        "loginFailed" => {
            let payload: Value =
                serde_json::from_slice(payload_bytes).unwrap_or_else(|_| json!({}));
            let msg = payload
                .get("errMsg")
                .and_then(|v| v.as_str())
                .unwrap_or("QQ 音乐登录失败，请重试");
            qq_set_state(shared, "error", json!({"status": "error", "message": msg})).await;
            return Ok(true);
        }
        "cookies" => {
            let payload: Value =
                serde_json::from_slice(payload_bytes).unwrap_or_else(|_| json!({}));
            match qq_confirm_login(shared, qrcode_id, &payload, ctx).await {
                Ok(data) => {
                    qq_set_state(shared, "confirmed", data).await;
                }
                Err(msg) => {
                    qq_set_state(shared, "error", json!({"status": "error", "message": msg})).await;
                }
            }
            return Ok(true);
        }
        _ => {}
    }
    Ok(false)
}

enum MqttEnd {
    Redirect(String),
    Done,
}

async fn qq_mqtt_once(
    qrcode_id: &str,
    shared: &Arc<TencentShared>,
    ctx: &AppCtx,
    mqtt_path: &str,
) -> Result<MqttEnd, String> {
    let url = format!("wss://mu.y.qq.com{mqtt_path}");
    let mut req = url
        .as_str()
        .into_client_request()
        .map_err(|e| format!("QQ 音乐扫码连接地址无效: {e}"))?;
    req.headers_mut()
        .insert("Sec-WebSocket-Protocol", "mqtt".parse().unwrap());
    req.headers_mut()
        .insert("Origin", "https://y.qq.com".parse().unwrap());
    req.headers_mut()
        .insert("Referer", "https://y.qq.com/".parse().unwrap());
    req.headers_mut()
        .insert("User-Agent", QQ_WEB_UA.parse().unwrap());
    let (mut ws, _) = tokio_tungstenite::connect_async(req)
        .await
        .map_err(|e| format!("QQ 音乐扫码连接失败: {e}"))?;
    tracing::info!(qrcode_id = %qrcode_id, path = %mqtt_path, "QQ 音乐扫码 MQTT 已连接");

    let client_id = {
        let mut rng = rand::rng();
        format!(
            "{}{}",
            chrono::Utc::now().timestamp_millis(),
            rng.random_range(1000..10000)
        )
    };
    let mut props = Vec::new();
    props.push(0x15u8);
    props.extend(mqtt_utf8("pass"));
    let connect_users = [
        ("tmeAppID", "qqmusic"),
        ("business", "management"),
        ("hashTag", qrcode_id),
        ("clientTag", "management.user"),
        ("userID", qrcode_id),
    ];
    for (k, v) in connect_users {
        props.push(0x26);
        props.extend(mqtt_utf8(k));
        props.extend(mqtt_utf8(v));
    }
    let mut connect_body = Vec::new();
    connect_body.extend(mqtt_utf8("MQTT"));
    connect_body.push(5);
    connect_body.push(0x02);
    connect_body.extend_from_slice(&45u16.to_be_bytes());
    connect_body.extend(mqtt_varint(props.len()));
    connect_body.extend(props);
    connect_body.extend(mqtt_utf8(&client_id));
    ws.send(WsMessage::Binary(mqtt_packet(0x10, &connect_body)))
        .await
        .map_err(|e| format!("QQ 音乐扫码连接发送失败: {e}"))?;

    let mut buf: Vec<u8> = Vec::new();
    let mut connected = false;
    let mut ping = tokio::time::interval(Duration::from_secs(30));
    ping.tick().await;
    loop {
        tokio::select! {
            msg = ws.next() => {
                let Some(msg) = msg else { break; };
                let msg = msg.map_err(|e| format!("QQ 音乐扫码连接中断: {e}"))?;
                let bytes = match msg {
                    WsMessage::Binary(b) => b.to_vec(),
                    WsMessage::Text(t) => t.as_bytes().to_vec(),
                    WsMessage::Ping(p) => { let _ = ws.send(WsMessage::Pong(p)).await; continue; }
                    WsMessage::Pong(_) => continue,
                    WsMessage::Close(frame) => {
                        tracing::info!(qrcode_id = %qrcode_id, frame = ?frame, "QQ 音乐扫码 MQTT 连接关闭");
                        break;
                    }
                    _ => continue,
                };
                buf.extend_from_slice(&bytes);
                while let Some(packet) = mqtt_take_packet(&mut buf) {
                    let packet_type = packet[0] >> 4;
                    match packet_type {
                        2 => {
                            if packet.len() < 4 { return Err("QQ 音乐扫码连接响应无效".into()); }
                            let reason = packet[2];
                            let mut pos = 3usize;
                            let (_, server_ref) = mqtt_parse_properties(&packet, &mut pos).unwrap_or_default();
                            tracing::info!(qrcode_id = %qrcode_id, reason = reason, server_ref = %server_ref, "QQ 音乐扫码 MQTT CONNACK");
                            if reason != 0 {
                                if reason == 0x9c || reason == 0x9d || !server_ref.is_empty() {
                                    return Ok(MqttEnd::Redirect(server_ref));
                                }
                                return Err(format!("QQ 音乐扫码连接被拒绝（原因码 {reason}）"));
                            }
                            if !server_ref.is_empty() {
                                return Ok(MqttEnd::Redirect(server_ref));
                            }
                            connected = true;
                            let mut sub_props = Vec::new();
                            for (k, v) in [("authorization", "tmelogin"), ("pubsub", "unicast")] {
                                sub_props.push(0x26u8);
                                sub_props.extend(mqtt_utf8(k));
                                sub_props.extend(mqtt_utf8(v));
                            }
                            let topic = format!("management.qrcode_login/{qrcode_id}");
                            let mut sub_body = Vec::new();
                            sub_body.extend_from_slice(&1u16.to_be_bytes());
                            sub_body.extend(mqtt_varint(sub_props.len()));
                            sub_body.extend(sub_props);
                            sub_body.extend(mqtt_utf8(&topic));
                            sub_body.push(0);
                            ws.send(WsMessage::Binary(mqtt_packet(0x82, &sub_body))).await
                                .map_err(|e| format!("QQ 音乐扫码订阅失败: {e}"))?;
                        }
                        3 => {
                            if qq_mqtt_handle_publish(shared, ctx, qrcode_id, &packet).await? {
                                let _ = ws.close(None).await;
                                return Ok(MqttEnd::Done);
                            }
                        }
                        9 => {
                            let mut pos = 1usize;
                            let _ = mqtt_read_varint(&packet, &mut pos);
                            pos += 2;
                            let _ = mqtt_parse_properties(&packet, &mut pos);
                            let code = packet.get(pos).copied().unwrap_or(0);
                            tracing::info!(qrcode_id = %qrcode_id, code = code, "QQ 音乐扫码订阅已确认");
                            if code >= 0x80 {
                                return Err("QQ 音乐扫码状态订阅失败，请重试".into());
                            }
                        }
                        13 => {}
                        _ => {}
                    }
                }
            }
            _ = ping.tick() => {
                if connected {
                    let _ = ws.send(WsMessage::Binary(vec![0xC0, 0x00])).await;
                }
            }
        }
    }
    Ok(MqttEnd::Done)
}

async fn qq_mqtt_loop(
    qrcode_id: String,
    shared: Arc<TencentShared>,
    ctx: AppCtx,
    start_path: String,
) {
    let mut path = start_path;
    let mut retries = 0u32;
    loop {
        match qq_mqtt_once(&qrcode_id, &shared, &ctx, &path).await {
            Ok(MqttEnd::Done) => return,
            Ok(MqttEnd::Redirect(reference)) => {
                tracing::warn!(qrcode_id = %qrcode_id, reference = %reference, path = %path, "QQ 音乐扫码 MQTT 节点迁移");
                retries += 1;
                if retries > 3 {
                    qq_set_state(
                        &shared,
                        "error",
                        json!({"status": "error", "message": "QQ 音乐扫码节点迁移失败，请重试"}),
                    )
                    .await;
                    return;
                }
                path = qq_mqtt_redirect_path(&path, &reference);
                tokio::time::sleep(Duration::from_secs(retries as u64)).await;
            }
            Err(msg) => {
                tracing::warn!(qrcode_id = %qrcode_id, error = %msg, "QQ 音乐扫码 MQTT 异常");
                let current = shared.state.lock().await.phase.clone();
                if current == "confirmed" || current == "expired" || current == "error" {
                    return;
                }
                qq_set_state(&shared, "error", json!({"status": "error", "message": msg})).await;
                return;
            }
        }
    }
}

async fn create_tencent(ctx: &AppCtx) -> Result<(String, Session, Duration), String> {
    let (qrcode_id, qrimg, expires_in) = qq_create_qr().await?;
    let shared = Arc::new(TencentShared {
        device: tokio::sync::Mutex::new(qq_device()),
        state: tokio::sync::Mutex::new(TencentState {
            phase: "waiting".into(),
            result: Some(json!({"status": "waiting", "message": "等待 QQ 音乐 App 扫码"})),
        }),
        init_lock: tokio::sync::Mutex::new(()),
    });
    let session = TencentSession {
        qrimg: qrimg.clone(),
        shared: shared.clone(),
        expires_at: Instant::now() + Duration::from_secs(expires_in + 60),
    };
    let task_shared = shared.clone();
    let task_ctx = ctx.clone();
    let task_id = qrcode_id.clone();
    tokio::spawn(async move {
        qq_mqtt_loop(task_id, task_shared, task_ctx, "/ws/handshake".into()).await;
    });
    Ok((
        qrcode_id,
        Session::Tencent(Arc::new(tokio::sync::Mutex::new(session))),
        Duration::from_secs(expires_in + 60),
    ))
}

async fn check_tencent(stored: &Stored) -> Result<Value, String> {
    let Session::Tencent(arc) = &stored.session else {
        return Err("会话类型错误".into());
    };
    let sess = arc.lock().await;
    if Instant::now() >= sess.expires_at {
        return Ok(json!({"status": "expired", "message": "二维码已过期，请刷新"}));
    }
    let state = sess.shared.state.lock().await;
    Ok(state
        .result
        .clone()
        .unwrap_or_else(|| json!({"status": "waiting", "message": "等待 QQ 音乐 App 扫码"})))
}

/* ============================ 汽水音乐扫码 ============================ */

const QS_API_BASE: &str = "https://api.qishui.com";
const QS_AID: &str = "386088";
const QS_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) SodaMusic/3.2.1 Chrome/136.0.7103.59 Electron/36.4.0 Safari/537.36";
const QS_SESSION_TTL: Duration = Duration::from_secs(180);
const QS_MIN_CHECK_INTERVAL: Duration = Duration::from_millis(2500);

struct QishuiSession {
    browser: Option<QishuiBrowser>,
    token: String,
    device_id: String,
    install_id: String,
    verify_portrait_id: String,
    ms_token: String,
    cookie: String,
    qrurl: String,
    qrimg: String,
    created_at: Instant,
    last_result: Option<Value>,
    last_check_at: Option<Instant>,
    cooldown_until: Option<Instant>,
    second_verify_decision: Option<Value>,
    second_verify_state: String,
    confirmed: Option<Value>,
}

impl QishuiSession {
    fn close(&mut self) {
        if let Some(mut browser) = self.browser.take() {
            browser.close();
        }
    }
}

fn qs_random_digits(length: usize) -> String {
    let mut rng = rand::rng();
    let mut out = String::new();
    out.push(char::from_digit(rng.random_range(1..=8), 10).unwrap_or('1'));
    while out.len() < length {
        out.push(char::from_digit(rng.random_range(0..10), 10).unwrap_or('0'));
    }
    out
}

fn qs_random_base64_url(size: usize) -> String {
    use rand::RngCore;
    let mut buf = vec![0u8; size];
    rand::rng().fill_bytes(&mut buf);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(buf)
}

fn qs_common_params(sess: &QishuiSession) -> Vec<(String, String)> {
    vec![
        ("passport_jssdk_version".into(), "2.4.13".into()),
        ("passport_jssdk_type".into(), "normal".into()),
        ("is_from_ttaccountsdk".into(), "1".into()),
        ("aid".into(), QS_AID.into()),
        ("language".into(), "zh".into()),
        ("account_sdk_source".into(), "web".into()),
        ("p_js_v".into(), "2.4.13".into()),
        ("p_js_t".into(), "pro".into()),
        ("p_zt".into(), "3.3.5".into()),
        ("p_ver".into(), "1.0.29".into()),
        ("request_host".into(), "app%3A%2F%2Fresources".into()),
        ("p_bd".into(), "1.0.0.41".into()),
        ("biz_trace_id".into(), rand_hex(4)),
        ("is_new_login".into(), "1".into()),
        ("is_from_iesaccountsaas".into(), "1".into()),
        ("device_id".into(), sess.device_id.clone()),
        ("install_id".into(), sess.install_id.clone()),
        ("did".into(), sess.device_id.clone()),
        ("iid".into(), sess.install_id.clone()),
        ("device_platform".into(), "PC".into()),
        ("version_code".into(), "3.5.2".into()),
        ("account_sdk_source_info".into(), "00".into()),
        ("msToken".into(), sess.ms_token.clone()),
    ]
}

fn qs_merge_params(base: Vec<(String, String)>, extra: &[(&str, String)]) -> Vec<(String, String)> {
    let mut out = base;
    for (k, v) in extra {
        if let Some(item) = out.iter_mut().find(|(bk, _)| bk == k) {
            item.1 = v.clone();
        } else {
            out.push(((*k).into(), v.clone()));
        }
    }
    out
}

fn qs_build_url(path: &str, params: &[(String, String)]) -> Result<String, String> {
    let mut url = url::Url::parse(QS_API_BASE)
        .map_err(|e| format!("汽水地址无效: {e}"))?
        .join(path)
        .map_err(|e| format!("汽水接口路径无效: {e}"))?;
    {
        let mut pairs = url.query_pairs_mut();
        for (k, v) in params {
            pairs.append_pair(k, v);
        }
    }
    Ok(url.to_string())
}

fn qs_official_scan_url(index_url: &str) -> Result<String, String> {
    let source = url::Url::parse(index_url).map_err(|_| "汽水二维码地址无效".to_string())?;
    let token = source
        .query_pairs()
        .find(|(k, _)| k == "token")
        .map(|(_, v)| v.to_string())
        .unwrap_or_default();
    if token.is_empty() {
        return Err("汽水二维码缺少登录 token".into());
    }
    let mut target = url::Url::parse("https://bff-pc.qishui.com/light/invoke/scan_login")
        .map_err(|e| e.to_string())?;
    target
        .query_pairs_mut()
        .append_pair("token", &token)
        .append_pair("os", "Windows")
        .append_pair("computer_name", "OpenMusic");
    Ok(target.to_string().replace('+', "%20"))
}

fn qs_form_encode(values: &[(String, String)]) -> String {
    let mut serializer = url::form_urlencoded::Serializer::new(String::new());
    for (k, v) in values {
        serializer.append_pair(k, v);
    }
    serializer.finish()
}

fn qs_merge_cookies(current: &str, incoming: &[(String, String)]) -> String {
    let mut pairs: HashMap<String, String> = HashMap::new();
    let mut order: Vec<String> = Vec::new();
    let mut add = |name: &str, value: &str| {
        let name = name.trim();
        if name.is_empty() {
            return;
        }
        if !pairs.contains_key(name) {
            order.push(name.to_string());
        }
        pairs.insert(name.to_string(), format!("{name}={value}"));
    };
    for part in current.split(';') {
        let part = part.trim();
        if let Some((k, _)) = part.split_once('=') {
            add(k, part.split_once('=').map(|x| x.1).unwrap_or(""));
        }
    }
    for (name, value) in incoming {
        add(name, value);
    }
    order
        .iter()
        .filter_map(|k| pairs.get(k).cloned())
        .collect::<Vec<_>>()
        .join("; ")
}

fn qs_merge_cookie_header(current: &str, raw: &str) -> String {
    let incoming: Vec<(String, String)> = raw
        .split([';', ','])
        .filter_map(|part| {
            let part = part.trim();
            let (k, v) = part.split_once('=')?;
            Some((
                k.trim().to_string(),
                v.trim().split(';').next().unwrap_or("").to_string(),
            ))
        })
        .filter(|(k, _)| !k.is_empty())
        .collect();
    qs_merge_cookies(current, &incoming)
}

async fn qs_request_passport(
    sess: &mut QishuiSession,
    method: &str,
    path: &str,
    params: &[(&str, String)],
    body_values: Option<&[(String, String)]>,
) -> Result<(Value, Vec<(String, String)>), String> {
    let all_params = qs_merge_params(qs_common_params(sess), params);
    let url = qs_build_url(path, &all_params)?;
    let trace_id = all_params
        .iter()
        .find(|(k, _)| k == "biz_trace_id")
        .map(|(_, v)| v.clone())
        .unwrap_or_default();
    let mut headers: Vec<(String, String)> = vec![
        ("Accept".into(), "application/json, text/javascript".into()),
        ("User-Agent".into(), QS_UA.into()),
        (
            "x-tt-passport-verify-portrait".into(),
            sess.verify_portrait_id.clone(),
        ),
        ("x-tt-passport-trace-id".into(), trace_id),
    ];
    let body = if let Some(values) = body_values {
        let encoded = qs_form_encode(values);
        headers.push((
            "Content-Type".into(),
            "application/x-www-form-urlencoded".into(),
        ));
        headers.push((
            "x-ss-stub".into(),
            md5_hex(encoded.as_bytes()).to_ascii_uppercase(),
        ));
        Some(encoded)
    } else {
        None
    };
    let browser = sess
        .browser
        .as_ref()
        .ok_or_else(|| "汽水签名会话已关闭".to_string())?;
    let resp = browser
        .request(method, &url, &headers, body.as_deref())
        .await?;
    if !resp.cookies.is_empty() {
        sess.cookie = qs_merge_cookies(&sess.cookie, &resp.cookies);
    }
    let payload: Value = serde_json::from_str(&resp.body)
        .map_err(|_| format!("汽水登录接口返回无效数据（HTTP {}）", resp.status))?;
    Ok((payload, resp.cookies))
}

fn qs_normalize_biz_params(value: Option<&Value>) -> Vec<(String, String)> {
    let Some(value) = value else {
        return Vec::new();
    };
    let parsed: Value = match value {
        Value::String(s) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                return Vec::new();
            }
            if let Ok(v) = serde_json::from_str::<Value>(trimmed) {
                v
            } else {
                let pairs: Vec<(String, Vec<String>)> =
                    url::form_urlencoded::parse(trimmed.as_bytes())
                        .map(|(k, v)| (k.to_string(), vec![v.to_string()]))
                        .collect();
                let mut obj = serde_json::Map::new();
                for (k, v) in pairs {
                    obj.insert(k, json!(v.into_iter().next().unwrap_or_default()));
                }
                Value::Object(obj)
            }
        }
        other => other.clone(),
    };
    let Some(obj) = parsed.as_object() else {
        return Vec::new();
    };
    obj.iter()
        .filter(|(_, v)| !v.is_null())
        .map(|(k, v)| {
            let text = match v {
                Value::String(s) => s.clone(),
                Value::Object(_) | Value::Array(_) => v.to_string(),
                Value::Bool(b) => b.to_string(),
                Value::Number(n) => n.to_string(),
                Value::Null => String::new(),
            };
            (k.clone(), text)
        })
        .collect()
}

async fn create_qishui(ctx: &AppCtx) -> Result<(String, Session, Duration), String> {
    let device_id = qs_random_digits(16);
    let install_id = qs_random_digits(15);
    let verify_portrait_id = format!("{}.login", uuid::Uuid::new_v4());
    let ms_token = format!("{}==", qs_random_base64_url(88));
    let host_url = format!(
        "http://{}:{}/themes/blackh/assets/qishui/security_host.html",
        ctx.cfg.render_host, ctx.cfg.render_port
    );
    let bdms_path = ctx.cfg.themes_dir.join("blackh/assets/qishui/bdms.js");
    let browser = QishuiBrowser::launch(&host_url, &bdms_path).await?;
    if let Err(e) = browser
        .set_storage(&[("xmst", &ms_token), ("xmsty", &ms_token)])
        .await
    {
        let mut browser = browser;
        browser.close();
        return Err(e);
    }
    let mut sess = QishuiSession {
        browser: Some(browser),
        token: String::new(),
        device_id,
        install_id,
        verify_portrait_id,
        ms_token,
        cookie: String::new(),
        qrurl: String::new(),
        qrimg: String::new(),
        created_at: Instant::now(),
        last_result: None,
        last_check_at: None,
        cooldown_until: None,
        second_verify_decision: None,
        second_verify_state: String::new(),
        confirmed: None,
    };
    let extra = vec![
        ("passport_jssdk_version", "2.4.13".into()),
        ("passport_jssdk_type", "normal".into()),
        ("is_from_ttaccountsdk", "1".into()),
        ("aid", QS_AID.into()),
        ("next", QS_API_BASE.into()),
        ("need_logo", "false".into()),
        ("need_short_url", "false".into()),
        ("is_new_login", "1".into()),
    ];
    let (payload, _) = match qs_request_passport(
        &mut sess,
        "GET",
        "/passport/web/get_qrcode/",
        &extra,
        None,
    )
    .await
    {
        Ok(v) => v,
        Err(e) => {
            sess.close();
            return Err(e);
        }
    };
    let data = payload.get("data").cloned().unwrap_or_else(|| json!({}));
    let message = payload
        .get("message")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let error_code = data.get("error_code").and_then(|v| v.as_i64()).unwrap_or(0);
    let token = value_to_string(data.get("token"));
    let index_url = value_to_string(data.get("qrcode_index_url"));
    if message != "success" || error_code != 0 || token.is_empty() {
        let msg = value_to_string(data.get("description"));
        let msg = if msg.is_empty() {
            message.to_string()
        } else {
            msg
        };
        sess.close();
        return Err(if msg.is_empty() {
            "汽水二维码生成失败".into()
        } else {
            msg
        });
    }
    let scan_url = match qs_official_scan_url(&index_url) {
        Ok(u) => u,
        Err(e) => {
            sess.close();
            return Err(e);
        }
    };
    let qrimg = qr_svg_data_url(&scan_url);
    sess.token = token.clone();
    sess.qrurl = scan_url;
    sess.qrimg = qrimg;
    Ok((
        token,
        Session::Qishui(Arc::new(tokio::sync::Mutex::new(sess))),
        QS_SESSION_TTL + Duration::from_secs(1),
    ))
}

fn qs_is_truthy(value: Option<&Value>) -> bool {
    matches!(value, Some(Value::Bool(true)))
}

fn qs_text(value: Option<&Value>) -> String {
    match value {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn qs_session_cookie_merge(sess: &mut QishuiSession, data: &Value, payload: &Value) {
    let mut extras: Vec<String> = Vec::new();
    for v in [
        data.get("session_cookie"),
        data.get("cookie"),
        payload.get("session_cookie"),
        payload.get("cookie"),
    ] {
        if let Some(s) = v.and_then(|x| x.as_str()) {
            if !s.trim().is_empty() {
                extras.push(s.to_string());
            }
        }
    }
    for v in [
        data.get("sessionid")
            .map(|x| format!("sessionid={}", value_to_string(Some(x)))),
        data.get("session_id")
            .map(|x| format!("sessionid={}", value_to_string(Some(x)))),
        data.pointer("/auth/sessionid")
            .map(|x| format!("sessionid={}", value_to_string(Some(x)))),
        data.pointer("/auth/session_id")
            .map(|x| format!("sessionid={}", value_to_string(Some(x)))),
    ] {
        if let Some(s) = v {
            if s != "sessionid=" {
                extras.push(s);
            }
        }
    }
    for raw in extras {
        sess.cookie = qs_merge_cookie_header(&sess.cookie, &raw);
    }
}

async fn check_qishui(stored: &Stored, key: &str) -> Result<Value, String> {
    let Session::Qishui(arc) = &stored.session else {
        return Err("会话类型错误".into());
    };
    let mut sess = arc.lock().await;
    if let Some(done) = &sess.confirmed {
        return Ok(done.clone());
    }
    if let Some(done) = &sess.last_result {
        if done.get("status").and_then(|v| v.as_str()) == Some("confirmed") {
            return Ok(done.clone());
        }
    }
    let now = Instant::now();
    if now.duration_since(sess.created_at) > QS_SESSION_TTL {
        sess.close();
        return Ok(
            json!({"platform": "qishui", "status": "expired", "loggedIn": false, "cookie": "", "message": "汽水二维码已过期，请重新生成"}),
        );
    }
    if let Some(until) = sess.cooldown_until {
        if until > now {
            if let Some(last) = &sess.last_result {
                return Ok(last.clone());
            }
        }
    }
    if let Some(last_at) = sess.last_check_at {
        if let Some(last) = &sess.last_result {
            if now.duration_since(last_at) < QS_MIN_CHECK_INTERVAL {
                return Ok(last.clone());
            }
        }
    }
    let body_values: Vec<(String, String)> = vec![
        ("need_logo".into(), "false".into()),
        ("need_short_url".into(), "false".into()),
        ("is_frontier".into(), "true".into()),
        ("token".into(), key.to_string()),
        ("is_new_login".into(), "1".into()),
        ("next".into(), QS_API_BASE.into()),
    ];
    let (payload, response_cookies) = qs_request_passport(
        &mut sess,
        "POST",
        "/passport/web/check_qrconnect/",
        &[],
        Some(&body_values),
    )
    .await?;
    let data = payload.get("data").cloned().unwrap_or_else(|| json!({}));
    let error_code = data.get("error_code").and_then(|v| v.as_i64()).unwrap_or(0);
    let raw_status = qs_text(data.get("status")).to_ascii_lowercase();
    let response_session_id = response_cookies
        .iter()
        .find(|(k, _)| k.eq_ignore_ascii_case("sessionid"))
        .map(|(_, v)| v.clone())
        .unwrap_or_default();
    if !response_session_id.is_empty() {
        sess.cookie = qs_merge_cookies(
            &sess.cookie,
            &[("sessionid".into(), response_session_id.clone())],
        );
    }
    let confirmed = raw_status == "3"
        || raw_status == "confirmed"
        || raw_status == "success"
        || qs_is_truthy(data.get("logged_in"))
        || qs_is_truthy(data.get("loggedIn"))
        || !qs_text(data.get("session_cookie")).is_empty()
        || !response_session_id.is_empty();
    if error_code == 2046 {
        sess.second_verify_decision = Some(data.clone());
        let general_params: serde_json::Map<String, Value> = qs_common_params(&sess)
            .into_iter()
            .map(|(k, v)| (k, json!(v)))
            .collect();
        let verify_ways: Vec<Value> = data
            .get("verify_ways")
            .and_then(|v| v.as_array())
            .map(|a| a.iter().take(5).cloned().collect())
            .unwrap_or_default();
        let result = json!({
            "platform": "qishui",
            "status": "second_verify",
            "loggedIn": false,
            "cookie": "",
            "message": if sess.second_verify_state == "failed" { "汽水二次验证未完成，请检查验证窗口后重试" } else { "请在汽水二次验证窗口中完成身份验证" },
            "secondVerify": {
                "required": true,
                "state": "pending",
                "decision": data,
                "generalParams": Value::Object(general_params),
                "verifyWays": verify_ways,
                "verifyScene": data.get("verify_scene_desc").and_then(|v| v.as_str()).or_else(|| data.get("passport_scene").and_then(|v| v.as_str())).unwrap_or(""),
            }
        });
        sess.last_result = Some(result.clone());
        sess.last_check_at = Some(Instant::now());
        return Ok(result);
    }
    if error_code == 2 || ["expired", "expire", "timeout"].contains(&raw_status.as_str()) {
        sess.close();
        let expired = json!({"platform": "qishui", "status": "expired", "loggedIn": false, "cookie": "", "message": "汽水二维码已过期，请重新生成"});
        sess.last_result = Some(expired.clone());
        sess.last_check_at = Some(Instant::now());
        return Ok(expired);
    }
    if error_code == 7 && !confirmed {
        sess.cooldown_until = Some(Instant::now() + Duration::from_secs(5));
        if let Some(last) = &sess.last_result {
            return Ok(last.clone());
        }
        return Ok(json!({
            "platform": "qishui",
            "status": "waiting",
            "loggedIn": false,
            "cookie": "",
            "retryAfterMs": 60000,
            "message": "汽水正在确认登录，请稍候…",
        }));
    }
    if error_code != 0 && !confirmed {
        let message = {
            let a = qs_text(data.get("description"));
            if a.is_empty() {
                qs_text(payload.get("message"))
            } else {
                a
            }
        };
        if (message.contains("访问太频繁")
            || message.contains("操作频繁")
            || message.contains("请求频繁")
            || message.contains("频率")
            || message.to_ascii_lowercase().contains("too many"))
            && sess.last_result.is_some()
        {
            return Ok(sess.last_result.clone().unwrap_or_else(|| json!({})));
        }
        return Err(if message.is_empty() {
            format!("汽水扫码失败（{error_code}）")
        } else {
            message
        });
    }
    if confirmed {
        qs_session_cookie_merge(&mut sess, &data, &payload);
        if !cookie_has_login(
            &sess.cookie,
            &["sessionid", "sessionid_ss", "sid_guard", "sid_tt"],
        ) {
            return Err("汽水扫码成功但未返回完整登录态，请重新扫码".into());
        }
        let result = json!({
            "platform": "qishui",
            "status": "confirmed",
            "loggedIn": true,
            "message": "登录成功，已保存汽水音乐 Cookie",
            "saved": true,
        });
        sess.confirmed = Some(result.clone());
        sess.last_result = Some(result.clone());
        sess.last_check_at = Some(Instant::now());
        save_theme_cookie(&stored_ctx(), "qishui", &sess.cookie)?;
        spawn_validate(stored_ctx(), "qishui");
        sess.close();
        return Ok(result);
    }
    let status = if ["1", "scanned", "scan", "已扫码"].contains(&raw_status.as_str()) {
        "scanned"
    } else {
        "waiting"
    };
    let result = json!({
        "platform": "qishui",
        "status": status,
        "loggedIn": false,
        "cookie": "",
        "message": qs_text(payload.get("message")),
    });
    sess.last_result = Some(result.clone());
    sess.last_check_at = Some(Instant::now());
    Ok(result)
}

/// 汽水二次验证桥接（由 security_host.html iframe 调用，能力凭证为二维码会话 key）。
pub async fn qishui_verify_start(State(_ctx): State<AppCtx>, body: Bytes) -> Json<Value> {
    let body = match parse_body(&body) {
        Ok(v) => v,
        Err(_) => return Json(json!({"success": false, "error": "请求体不是有效 JSON"})),
    };
    let Some(key) = body
        .get("key")
        .or_else(|| body.get("token"))
        .and_then(|v| v.as_str())
    else {
        return Json(json!({"success": false, "error": "缺少二维码会话标识"}));
    };
    let Some(stored) = get_session(key, "qishui") else {
        return Json(json!({"success": false, "error": "汽水二维码会话已过期，请重新生成"}));
    };
    let Session::Qishui(arc) = &stored.session else {
        return Json(json!({"success": false, "error": "会话类型错误"}));
    };
    let sess = arc.lock().await;
    let Some(decision) = &sess.second_verify_decision else {
        return Json(json!({"success": false, "error": "当前会话不需要二次验证"}));
    };
    let general_params: serde_json::Map<String, Value> = qs_common_params(&sess)
        .into_iter()
        .map(|(k, v)| (k, json!(v)))
        .collect();
    let verify_ways: Vec<Value> = decision
        .get("verify_ways")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().take(5).cloned().collect())
        .unwrap_or_default();
    Json(json!({
        "success": true,
        "data": {
            "required": true,
            "state": "pending",
            "decision": decision,
            "generalParams": Value::Object(general_params),
            "verifyWays": verify_ways,
            "verifyScene": decision.get("verify_scene_desc").and_then(|v| v.as_str()).or_else(|| decision.get("passport_scene").and_then(|v| v.as_str())).unwrap_or(""),
        }
    }))
}

pub async fn qishui_verify_request(State(_ctx): State<AppCtx>, body: Bytes) -> Json<Value> {
    let body = match parse_body(&body) {
        Ok(v) => v,
        Err(_) => return Json(json!({"success": false, "error": "请求体不是有效 JSON"})),
    };
    let Some(key) = body
        .get("key")
        .or_else(|| body.get("token"))
        .and_then(|v| v.as_str())
    else {
        return Json(json!({"success": false, "error": "缺少二维码会话标识"}));
    };
    let Some(stored) = get_session(key, "qishui") else {
        return Json(json!({"success": false, "error": "汽水二维码会话已过期，请重新生成"}));
    };
    let Session::Qishui(arc) = &stored.session else {
        return Json(json!({"success": false, "error": "会话类型错误"}));
    };
    let req = body.get("request").cloned().unwrap_or_else(|| json!({}));
    let target = req.get("url").and_then(|v| v.as_str()).unwrap_or("");
    let Ok(parsed) = url::Url::parse(target) else {
        return Json(json!({"success": false, "error": "汽水验证请求目标不受支持"}));
    };
    let allowed_hosts = ["api.qishui.com", "auth.zijieapi.com", "bff-pc.qishui.com"];
    let host = parsed.host_str().unwrap_or("");
    if parsed.scheme() != "https"
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || !allowed_hosts.contains(&host)
    {
        return Json(json!({"success": false, "error": "汽水验证请求目标不受支持"}));
    }
    let method = req
        .get("method")
        .and_then(|v| v.as_str())
        .unwrap_or("GET")
        .to_ascii_uppercase();
    let mut headers: Vec<(String, String)> = Vec::new();
    if let Some(obj) = req.get("headers").and_then(|v| v.as_object()) {
        for (k, v) in obj {
            if ["cookie", "host", "content-length", "origin", "referer"]
                .contains(&k.to_ascii_lowercase().as_str())
            {
                continue;
            }
            headers.push((k.clone(), value_to_string(Some(v))));
        }
    }
    let req_body = req.get("body").and_then(|v| {
        if v.is_null() {
            None
        } else if let Some(s) = v.as_str() {
            Some(s.to_string())
        } else {
            Some(v.to_string())
        }
    });
    let mut sess = arc.lock().await;
    let Some(browser) = sess.browser.as_ref() else {
        return Json(json!({"success": false, "error": "汽水签名会话已关闭"}));
    };
    let resp = match browser
        .request(&method, target, &headers, req_body.as_deref())
        .await
    {
        Ok(r) => r,
        Err(e) => return Json(json!({"success": false, "error": e})),
    };
    if !resp.cookies.is_empty() {
        sess.cookie = qs_merge_cookies(&sess.cookie, &resp.cookies);
    }
    let cookies: Vec<Value> = resp
        .cookies
        .iter()
        .map(|(n, v)| json!({"name": n, "value": v}))
        .collect();
    Json(json!({
        "success": true,
        "data": {
            "status": resp.status,
            "body": resp.body,
            "responseURL": resp.response_url,
            "headers": resp.headers,
            "cookies": cookies,
        }
    }))
}

pub async fn qishui_verify_complete(State(ctx): State<AppCtx>, body: Bytes) -> Json<Value> {
    let body = match parse_body(&body) {
        Ok(v) => v,
        Err(_) => return Json(json!({"success": false, "error": "请求体不是有效 JSON"})),
    };
    let Some(key) = body
        .get("key")
        .or_else(|| body.get("token"))
        .and_then(|v| v.as_str())
    else {
        return Json(json!({"success": false, "error": "缺少二维码会话标识"}));
    };
    let Some(stored) = get_session(key, "qishui") else {
        return Json(json!({"success": false, "error": "汽水二次验证会话已过期，请重新扫码"}));
    };
    let Session::Qishui(arc) = &stored.session else {
        return Json(json!({"success": false, "error": "会话类型错误"}));
    };
    let mut sess = arc.lock().await;
    let Some(decision) = sess.second_verify_decision.clone() else {
        return Json(json!({"success": false, "error": "汽水二次验证会话已过期，请重新扫码"}));
    };
    let biz_params = qs_normalize_biz_params(decision.get("biz_params"));
    let mut body_values: Vec<(String, String)> = vec![
        ("need_logo".into(), "false".into()),
        ("need_short_url".into(), "false".into()),
        ("is_frontier".into(), "true".into()),
        ("token".into(), key.to_string()),
        ("is_new_login".into(), "1".into()),
        ("next".into(), QS_API_BASE.into()),
    ];
    for (k, v) in biz_params {
        if let Some(item) = body_values.iter_mut().find(|(bk, _)| bk == &k) {
            item.1 = v;
        } else {
            body_values.push((k, v));
        }
    }
    let query_extra = vec![("isResend", "true".to_string())];
    let (payload, _) = match qs_request_passport(
        &mut sess,
        "POST",
        "/passport/web/check_qrconnect/",
        &query_extra,
        Some(&body_values),
    )
    .await
    {
        Ok(v) => v,
        Err(e) => return Json(json!({"success": false, "error": e})),
    };
    let data = payload.get("data").cloned().unwrap_or_else(|| json!({}));
    let error_code = data.get("error_code").and_then(|v| v.as_i64()).unwrap_or(0);
    if error_code == 2046 {
        sess.second_verify_state = "failed".into();
        let result = json!({
            "platform": "qishui",
            "status": "second_verify",
            "loggedIn": false,
            "cookie": "",
            "message": "二次验证已返回，但汽水仍要求再次验证",
        });
        sess.last_result = Some(result.clone());
        return Json(json!({"success": true, "data": result}));
    }
    if error_code != 0 {
        let msg = {
            let a = qs_text(data.get("description"));
            if a.is_empty() {
                qs_text(payload.get("message"))
            } else {
                a
            }
        };
        return Json(
            json!({"success": false, "error": if msg.is_empty() { format!("汽水扫码失败（{error_code}）") } else { msg }}),
        );
    }
    qs_session_cookie_merge(&mut sess, &data, &payload);
    let raw_status = qs_text(data.get("status")).to_ascii_lowercase();
    let confirmed = raw_status == "3"
        || raw_status == "confirmed"
        || !qs_text(data.get("session_cookie")).is_empty();
    if !confirmed
        || !cookie_has_login(
            &sess.cookie,
            &["sessionid", "sessionid_ss", "sid_guard", "sid_tt"],
        )
    {
        let msg = {
            let a = qs_text(data.get("description"));
            if a.is_empty() {
                qs_text(payload.get("message"))
            } else {
                a
            }
        };
        let result = json!({
            "platform": "qishui",
            "status": "waiting",
            "loggedIn": false,
            "cookie": "",
            "message": if msg.is_empty() { "验证已提交，等待汽水确认".to_string() } else { msg },
        });
        sess.last_result = Some(result.clone());
        return Json(json!({"success": true, "data": result}));
    }
    let result = json!({
        "platform": "qishui",
        "status": "confirmed",
        "loggedIn": true,
        "message": "登录成功，已保存汽水音乐 Cookie",
        "saved": true,
    });
    sess.last_result = Some(result.clone());
    sess.confirmed = Some(result.clone());
    let cookie = sess.cookie.clone();
    let _ = save_theme_cookie(&ctx, "qishui", &cookie);
    spawn_validate(ctx.clone(), "qishui");
    sess.close();
    Json(json!({"success": true, "data": result}))
}

/* ============================ HTTP 处理 ============================ */

tokio::task_local! {
    static REQ_CTX: AppCtx;
}

fn stored_ctx() -> AppCtx {
    REQ_CTX.try_with(|c| c.clone()).expect("request context")
}

pub async fn create_qr(State(ctx): State<AppCtx>, headers: HeaderMap, body: Bytes) -> ApiResult {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let platform = body
        .get("platform")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let edition = body
        .get("kugouPlatform")
        .and_then(|v| v.as_str())
        .or_else(|| body.get("edition").and_then(|v| v.as_str()));
    let created = match platform.as_str() {
        "netease" => create_netease().await,
        "kugou" => create_kugou(edition).await,
        "tencent" => create_tencent(&ctx).await,
        "qishui" => create_qishui(&ctx).await,
        _ => return Err(err(400, "不支持的扫码平台")),
    };
    match created {
        Ok((key, session, ttl)) => {
            let (upstream_qrimg, upstream_qrurl) = match &session {
                Session::Tencent(arc) => (Some(arc.lock().await.qrimg.clone()), None),
                Session::Qishui(arc) => {
                    let s = arc.lock().await;
                    (Some(s.qrimg.clone()), Some(s.qrurl.clone()))
                }
                _ => (None, None),
            };
            store_session(key.clone(), leaked_platform(&platform), ttl, session);
            let qrurl = upstream_qrurl.unwrap_or_else(|| match platform.as_str() {
                "netease" => format!("https://music.163.com/login?codekey={key}"),
                "kugou" => format!(
                    "https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode={}",
                    urlencode(&key)
                ),
                _ => String::new(),
            });
            let qrimg = upstream_qrimg.unwrap_or_else(|| qr_svg_data_url(&qrurl));
            let message = match platform.as_str() {
                "netease" => "请使用网易云音乐 App 扫码".to_string(),
                "kugou" => {
                    let p = kugou_profile(edition);
                    format!(
                        "请使用酷狗音乐 App 扫码（{}）",
                        if p.name == "standard" {
                            "酷狗正版"
                        } else {
                            "酷狗概念版"
                        }
                    )
                }
                "tencent" => "请使用 QQ 音乐 App 扫码".to_string(),
                "qishui" => "请使用已登录的汽水音乐 App 扫码确认登录".to_string(),
                _ => String::new(),
            };
            let mut data = json!({
                "platform": platform,
                "key": key,
                "qrurl": qrurl,
                "qrimg": qrimg,
                "message": message,
            });
            if platform == "kugou" {
                data["kugouPlatform"] = json!(kugou_profile(edition).name);
            }
            Ok(ok(data))
        }
        Err(msg) => Err(err(502, msg)),
    }
}

fn leaked_platform(platform: &str) -> &'static str {
    match platform {
        "netease" => "netease",
        "kugou" => "kugou",
        "tencent" => "tencent",
        "qishui" => "qishui",
        _ => "unknown",
    }
}

pub async fn check_qr(State(ctx): State<AppCtx>, headers: HeaderMap, body: Bytes) -> ApiResult {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let platform = body
        .get("platform")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let key = body
        .get("key")
        .and_then(|v| v.as_str())
        .or_else(|| body.get("token").and_then(|v| v.as_str()))
        .or_else(|| body.get("qrsig").and_then(|v| v.as_str()))
        .unwrap_or("")
        .trim()
        .to_string();
    if key.is_empty() {
        return Err(err(400, "缺少二维码会话标识"));
    }
    let Some(stored) = get_session(&key, &platform) else {
        return Ok(ok(
            json!({"status": "expired", "message": "二维码会话不存在或已过期"}),
        ));
    };
    let result = REQ_CTX
        .scope(ctx.clone(), async {
            match platform.as_str() {
                "netease" => check_netease(&stored, &key).await,
                "kugou" => check_kugou(&stored, &key).await,
                "tencent" => check_tencent(&stored).await,
                "qishui" => check_qishui(&stored, &key).await,
                _ => Err("不支持的扫码平台".into()),
            }
        })
        .await;
    match result {
        Ok(data) => Ok(ok(data)),
        Err(msg) => Err(err(502, msg)),
    }
}

/* ============================ Cookie 状态校验与自动维护 ============================ */

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn active_cfg(ctx: &AppCtx) -> Value {
    let conn = ctx.conn();
    let raw: Option<String> = conn
        .query_row(
            "SELECT config FROM themes WHERE active=1 LIMIT 1",
            [],
            |r| r.get(0),
        )
        .optional()
        .ok()
        .flatten();
    raw.and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or_else(|| json!({}))
}

fn read_theme_cookie(ctx: &AppCtx, platform: &str) -> String {
    let Some(key) = cookie_key_for(platform) else {
        return String::new();
    };
    let cfg = active_cfg(ctx);
    cfg.get(key)
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("")
        .to_string()
}

fn cookie_pairs_map(raw: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for part in raw.split(';') {
        let part = part.trim();
        if let Some((k, v)) = part.split_once('=') {
            let k = k.trim();
            if !k.is_empty() {
                map.insert(k.to_string(), v.trim().to_string());
            }
        }
    }
    map
}

fn cookie_get(map: &HashMap<String, String>, keys: &[&str]) -> String {
    for key in keys {
        if let Some(v) = map.get(*key).filter(|v| !v.trim().is_empty()) {
            return v.trim().to_string();
        }
    }
    String::new()
}

fn mk_status(
    platform: &str,
    status: &str,
    valid: bool,
    message: &str,
    user: Option<Value>,
    extra: Value,
) -> Value {
    let mut out = json!({
        "platform": platform,
        "status": status,
        "valid": valid,
        "message": message,
        "checkedAt": now_ms(),
    });
    if let Some(user) = user {
        out["userInfo"] = user;
    }
    if let Some(extra_obj) = extra.as_object() {
        for (k, v) in extra_obj {
            out[k] = v.clone();
        }
    }
    out
}

fn save_auth_status(ctx: &AppCtx, platform: &str, status: &Value) {
    let conn = ctx.conn();
    let row: Option<(String, String)> = conn
        .query_row(
            "SELECT theme_id, COALESCE(config,'{}') FROM themes WHERE active=1 LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .ok()
        .flatten();
    let Some((theme_id, raw)) = row else {
        return;
    };
    let mut cfg: Value = serde_json::from_str(&raw).unwrap_or_else(|_| json!({}));
    if !cfg.is_object() {
        cfg = json!({});
    }
    let mut statuses = cfg
        .get("musicAuthStatus")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    statuses.insert(platform.to_string(), status.clone());
    cfg["musicAuthStatus"] = Value::Object(statuses);
    let _ = conn.execute(
        "UPDATE themes SET config=?1 WHERE theme_id=?2",
        [cfg.to_string(), theme_id],
    );
}

fn collect_auth_statuses(ctx: &AppCtx) -> Value {
    let cfg = active_cfg(ctx);
    let stored = cfg
        .get("musicAuthStatus")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();
    let mut platforms = serde_json::Map::new();
    for platform in ["netease", "tencent", "kugou", "qishui"] {
        let key = cookie_key_for(platform).unwrap_or("");
        let configured = cfg
            .get(key)
            .and_then(|v| v.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        let mut status = if configured {
            stored.get(platform).cloned().unwrap_or_else(|| {
                json!({
                    "platform": platform,
                    "status": "pending",
                    "valid": false,
                    "message": "已保存 Cookie，等待检测",
                })
            })
        } else {
            json!({
                "platform": platform,
                "status": "unconfigured",
                "valid": false,
                "message": "未配置，请扫码登录",
            })
        };
        status["configured"] = json!(configured);
        platforms.insert(platform.to_string(), status);
    }
    json!({"platforms": Value::Object(platforms), "updatedAt": now_ms()})
}

fn tencent_cookie_age_secs(map: &HashMap<String, String>) -> Option<i64> {
    let raw = cookie_get(map, &["psrf_musickey_createtime"]);
    let ts = raw.parse::<i64>().ok()?;
    if ts <= 0 {
        return None;
    }
    let ts = if ts > 1_000_000_000_000 {
        ts / 1000
    } else {
        ts
    };
    Some(chrono::Utc::now().timestamp() - ts)
}

async fn validate_netease_cookie(cookie: &str) -> Value {
    if !cookie_has_login(cookie, &["MUSIC_U", "MUSIC_A"]) {
        return mk_status(
            "netease",
            "invalid",
            false,
            "Cookie 缺少 MUSIC_U 登录态，请重新扫码",
            None,
            json!({}),
        );
    }
    let resp = QR_CLIENT
        .post("https://music.163.com/api/nuser/account/get")
        .header("User-Agent", NE_UA)
        .header("Referer", "https://music.163.com/")
        .header("Cookie", cookie)
        .body("")
        .send()
        .await;
    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            return mk_status(
                "netease",
                "error",
                false,
                &format!("网易云状态检测失败: {e}"),
                None,
                json!({}),
            );
        }
    };
    let payload: Value = match resp.json().await {
        Ok(v) => v,
        Err(e) => {
            return mk_status(
                "netease",
                "error",
                false,
                &format!("网易云状态响应无效: {e}"),
                None,
                json!({}),
            );
        }
    };
    let code = payload.get("code").and_then(|v| v.as_i64()).unwrap_or(-1);
    let account = payload.get("account").filter(|v| !v.is_null());
    let profile = payload.get("profile").filter(|v| !v.is_null());
    if code == 200 && account.is_some() {
        let nickname = profile
            .and_then(|p| p.get("nickname"))
            .and_then(|v| v.as_str())
            .or_else(|| {
                account
                    .and_then(|a| a.get("userName"))
                    .and_then(|v| v.as_str())
            })
            .unwrap_or("网易云用户");
        let avatar = profile
            .and_then(|p| p.get("avatarUrl"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let vip_type = profile
            .and_then(|p| p.get("vipType"))
            .and_then(|v| v.as_i64())
            .unwrap_or(0);
        mk_status(
            "netease",
            "valid",
            true,
            "Cookie 有效",
            Some(json!({
                "userId": account.and_then(|a| a.get("id")).cloned().unwrap_or(Value::Null),
                "nickname": nickname,
                "avatarUrl": avatar,
                "vipType": vip_type,
                "isVip": vip_type > 0,
            })),
            json!({}),
        )
    } else if code == 301 || code == 200 {
        mk_status(
            "netease",
            "invalid",
            false,
            "Cookie 已过期，请重新扫码登录",
            None,
            json!({"code": code}),
        )
    } else {
        let msg = payload
            .get("message")
            .and_then(|v| v.as_str())
            .or_else(|| payload.get("msg").and_then(|v| v.as_str()))
            .unwrap_or("未知错误");
        mk_status(
            "netease",
            "invalid",
            false,
            &format!("网易云 Cookie 验证失败: {msg}"),
            None,
            json!({"code": code}),
        )
    }
}

fn qq_validation_body(uin: &str, authst: &str, login_type: i64, radio: bool) -> Value {
    let digits: String = uin.chars().filter(|c| c.is_ascii_digit()).collect();
    let uin_val: Value = digits
        .parse::<u64>()
        .map(|n| Value::Number(n.into()))
        .unwrap_or_else(|_| json!(0));
    let mut comm = json!({
        "ct": 11,
        "cv": 14090008,
        "uin": uin_val,
        "format": "json",
        "authst": authst,
        "tmeLoginType": login_type,
    });
    if radio {
        json!({
            "comm": comm,
            "radio": {
                "module": "music.radioProxy.MbTrackRadioSvr",
                "method": "get_radio_track",
                "param": {"id": 99, "num": 1, "from": 0, "scene": 0, "song_ids": []}
            }
        })
    } else {
        // UserInfoSvr 不需要 uin 以字符串传，comme 结构保持一致
        comm["ct"] = json!(11);
        json!({"comm": comm, "req_0": {"module": "music.UserInfoSvr", "method": "GetUserInfo", "param": {}}})
    }
}

async fn validate_tencent_cookie(cookie: &str) -> Value {
    let map = cookie_pairs_map(cookie);
    let uin = cookie_get(&map, &["uin", "wxuin", "qqmusic_uin"]);
    let authst = cookie_get(&map, &["qqmusic_key", "qm_keyst"]);
    if uin.is_empty() || authst.is_empty() {
        return mk_status(
            "tencent",
            "invalid",
            false,
            "Cookie 缺少有效的 uin 或 qqmusic_key",
            None,
            json!({}),
        );
    }
    let login_type = cookie_get(&map, &["tmeLoginType", "login_type"])
        .parse::<i64>()
        .ok()
        .filter(|v| *v > 0)
        .unwrap_or(2);
    let invalid_codes = [1000i64, 104400, 104401];
    let body = qq_validation_body(&uin, &authst, login_type, false);
    let resp = QR_CLIENT
        .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
        .header("User-Agent", "Mozilla/5.0")
        .header("Referer", "https://y.qq.com/")
        .header("Cookie", cookie)
        .json(&body)
        .send()
        .await;
    let result: Value = match resp {
        Ok(r) if r.status().is_success() => match r.json().await {
            Ok(v) => v,
            Err(e) => {
                return mk_status(
                    "tencent",
                    "error",
                    false,
                    &format!("QQ 音乐状态响应无效: {e}"),
                    None,
                    json!({}),
                );
            }
        },
        Ok(r) => {
            return mk_status(
                "tencent",
                "error",
                false,
                &format!("QQ 音乐状态检测失败（HTTP {}）", r.status().as_u16()),
                None,
                json!({}),
            );
        }
        Err(e) => {
            return mk_status(
                "tencent",
                "error",
                false,
                &format!("QQ 音乐状态检测失败: {e}"),
                None,
                json!({}),
            );
        }
    };
    let pcode = result
        .pointer("/req_0/code")
        .and_then(|v| v.as_i64())
        .unwrap_or(-1);
    let top_code = result.get("code").and_then(|v| v.as_i64()).unwrap_or(0);
    if pcode == 0 {
        let data = result
            .pointer("/req_0/data")
            .cloned()
            .unwrap_or_else(|| json!({}));
        let nickname = data
            .get("nick")
            .and_then(|v| v.as_str())
            .unwrap_or("QQ 用户");
        let avatar = data.get("headpic").and_then(|v| v.as_str()).unwrap_or("");
        let vip = data.get("vip").and_then(|v| v.as_i64()).unwrap_or(0);
        return mk_status(
            "tencent",
            "valid",
            true,
            "Cookie 有效",
            Some(json!({
                "userId": data.get("uin").cloned().unwrap_or(json!(uin)),
                "nickname": nickname,
                "avatarUrl": avatar,
                "vipType": if vip > 0 { 1 } else { 0 },
                "isVip": vip > 0,
            })),
            json!({}),
        );
    }
    if invalid_codes.contains(&pcode) || invalid_codes.contains(&top_code) {
        return mk_status(
            "tencent",
            "invalid",
            false,
            "Cookie 已过期，请重新扫码登录",
            None,
            json!({"code": if pcode != 0 { pcode } else { top_code }}),
        );
    }
    // 非鉴权错误：使用 get_radio_track 探测登录态，避免上游抖动误判失效。
    let probe = qq_validation_body(&uin, &authst, login_type, true);
    let probe_res: Value = match QR_CLIENT
        .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
        .header("User-Agent", "Mozilla/5.0")
        .header("Referer", "https://y.qq.com/")
        .header("Cookie", cookie)
        .json(&probe)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r.json().await.unwrap_or_else(|_| json!({})),
        _ => json!({}),
    };
    let radio_code = probe_res
        .pointer("/radio/code")
        .and_then(|v| v.as_i64())
        .unwrap_or(-1);
    if radio_code == 0 {
        let data = probe_res
            .pointer("/radio/data")
            .cloned()
            .unwrap_or_else(|| json!({}));
        let nickname = data
            .pointer("/user_info/nick")
            .and_then(|v| v.as_str())
            .or_else(|| data.pointer("/data/0/nick").and_then(|v| v.as_str()))
            .unwrap_or("QQ 用户");
        return mk_status(
            "tencent",
            "valid",
            true,
            "Cookie 有效（会话探测）",
            Some(json!({"userId": uin, "nickname": nickname, "avatarUrl": "", "isVip": false})),
            json!({"uncertain": true}),
        );
    }
    if invalid_codes.contains(&radio_code) {
        return mk_status(
            "tencent",
            "invalid",
            false,
            "Cookie 已过期，请重新扫码登录",
            None,
            json!({"code": radio_code}),
        );
    }
    mk_status(
        "tencent",
        "valid",
        true,
        "Cookie 有效（非鉴权错误，暂按有效处理）",
        Some(json!({"userId": uin, "nickname": "QQ 用户", "avatarUrl": "", "isVip": false})),
        json!({"uncertain": true}),
    )
}

fn qq_device_from_cookie(map: &HashMap<String, String>) -> QQDevice {
    let mut dev = qq_device();
    let raw = cookie_get(map, &["psrf_qqdevice"]);
    if !raw.is_empty() {
        if let Ok(bytes) = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(raw.as_bytes()) {
            if let Ok(v) = serde_json::from_slice::<Value>(&bytes) {
                let s = |k: &str| v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                let guid = s("guid");
                let android_id = s("androidId");
                let release = s("release");
                let sdk = s("sdk");
                let model = s("model");
                let fingerprint = s("fingerprint");
                let q16 = s("q16");
                let q36 = s("q36");
                if !guid.is_empty() {
                    dev.guid = guid;
                }
                if !android_id.is_empty() {
                    dev.android_id = android_id;
                }
                if !release.is_empty() {
                    dev.release = release;
                }
                if !sdk.is_empty() {
                    dev.sdk = sdk;
                }
                if !model.is_empty() {
                    dev.model = model;
                }
                if !fingerprint.is_empty() {
                    dev.fingerprint = fingerprint;
                }
                if !q16.is_empty() && !q36.is_empty() {
                    dev.qimei = Some((q16, q36));
                }
            }
        }
    }
    dev
}

async fn refresh_tencent_cookie(raw: &str) -> Result<String, String> {
    let map = cookie_pairs_map(raw);
    let uin = cookie_get(&map, &["uin", "wxuin", "qqmusic_uin"]);
    let digits: String = uin.chars().filter(|c| c.is_ascii_digit()).collect();
    let musickey = cookie_get(&map, &["qqmusic_key", "qm_keyst"]);
    if digits.is_empty() || musickey.is_empty() {
        return Err("UIN 或 qqmusic_key 缺失，无法续期".into());
    }
    let refresh_key = cookie_get(&map, &["refresh_key"]);
    let refresh_token = cookie_get(&map, &["psrf_qqrefresh_token", "refresh_token"]);
    if refresh_key.is_empty() && refresh_token.is_empty() {
        return Err(
            "Cookie 缺少 refresh_key / psrf_qqrefresh_token，无法续期，请重新扫码登录".into(),
        );
    }
    let access_token = cookie_get(&map, &["psrf_qqaccess_token", "access_token"]);
    let openid = cookie_get(&map, &["psrf_qqopenid", "openid"]);
    let unionid = cookie_get(&map, &["unionid"]);
    let expired_at: i64 = cookie_get(&map, &["psrf_access_token_expiresAt"])
        .parse::<i64>()
        .unwrap_or(0);
    let str_musicid = cookie_get(&map, &["str_musicid"]);
    let str_musicid = if str_musicid.is_empty() {
        digits.clone()
    } else {
        str_musicid
    };
    let tme_login = cookie_get(&map, &["tmeLoginType"])
        .parse::<i64>()
        .unwrap_or(0);
    let login_type_raw = cookie_get(&map, &["login_type"])
        .parse::<i64>()
        .unwrap_or(0);
    let login_type = if tme_login > 0 {
        tme_login
    } else if musickey.starts_with("W_X") {
        1
    } else if login_type_raw > 0 && login_type_raw != 2 {
        login_type_raw
    } else {
        2
    };
    let musicid_val: Value = digits
        .parse::<u64>()
        .map(|n| Value::Number(n.into()))
        .unwrap_or_else(|_| json!(0));
    let param = match login_type {
        1 => json!({
            "openid": openid,
            "refresh_token": refresh_token,
            "str_musicid": str_musicid,
            "musickey": musickey,
            "unionid": unionid,
            "refresh_key": refresh_key,
            "loginMode": 2,
        }),
        2 => json!({
            "openid": openid,
            "access_token": access_token,
            "refresh_token": refresh_token,
            "expired_in": expired_at,
            "musicid": musicid_val,
            "musickey": musickey,
            "refresh_key": refresh_key,
            "loginMode": 2,
        }),
        _ => json!({
            "openid": openid,
            "access_token": access_token,
            "refresh_token": refresh_token,
            "expired_in": expired_at,
            "str_musicid": str_musicid,
            "musicid": musicid_val,
            "musickey": musickey,
            "unionid": unionid,
            "refresh_key": refresh_key,
            "loginMode": 2,
        }),
    };
    let device = qq_device_from_cookie(&map);
    let existing_device_cookie = cookie_get(&map, &["psrf_qqdevice"]);
    let device_cookie = if existing_device_cookie.is_empty() {
        qq_encode_device_cookie(&device)
    } else {
        existing_device_cookie
    };
    let shared = TencentShared {
        device: tokio::sync::Mutex::new(device),
        state: tokio::sync::Mutex::new(TencentState {
            phase: "refresh".into(),
            result: None,
        }),
        init_lock: tokio::sync::Mutex::new(()),
    };
    qq_ensure_qimei(&shared).await?;
    let overrides = json!({
        "tmeLoginType": login_type,
        "qq": digits,
        "authst": musickey,
        "uin": musicid_val,
    });
    let (top_code, p_code, data) = qq_post_musicu_raw(
        &shared,
        "music.login.LoginServer",
        "Login",
        param,
        overrides,
    )
    .await?;
    let new_key = value_to_string(data.get("musickey"));
    if new_key.is_empty() {
        let code = if p_code != 0 { p_code } else { top_code };
        let msg = match code {
            1000 | 104400 | 104401 => "登录态无效或已过期，请重新扫码".to_string(),
            20279 => "登录设备数量超限".to_string(),
            104604 => "操作过于频繁，请稍后重试".to_string(),
            _ => data
                .get("errMsg")
                .and_then(|v| v.as_str())
                .or_else(|| data.get("errmsg").and_then(|v| v.as_str()))
                .map(|s| s.to_string())
                .unwrap_or_else(|| format!("错误码 {code}")),
        };
        return Err(format!("Cookie 刷新失败: {msg}"));
    }
    let raw_music_id = {
        let a = value_to_string(data.get("str_musicid"));
        if a.is_empty() {
            value_to_string(data.get("musicid"))
        } else {
            a
        }
    };
    let music_id = raw_music_id
        .trim()
        .trim_start_matches(['o', 'O'])
        .to_string();
    let fallback = digits.clone();
    let music_id = if music_id.is_empty() {
        fallback
    } else {
        music_id
    };
    let uin_new = format!("o{music_id}");
    let mut updates: Vec<String> = vec![
        format!("uin={uin_new}"),
        format!("wxuin={uin_new}"),
        format!("str_musicid={music_id}"),
        format!("qqmusic_key={new_key}"),
        format!("qm_keyst={new_key}"),
        format!("p_lskey={new_key}"),
        format!("psrf_qqdevice={device_cookie}"),
    ];
    let login_data_keys: [(&str, &[&str]); 8] = [
        ("refresh_key", &["refresh_key"]),
        ("psrf_qqaccess_token", &["access_token"]),
        ("psrf_qqopenid", &["openid"]),
        ("unionid", &["unionid"]),
        ("psrf_qqrefresh_token", &["refresh_token"]),
        ("psrf_access_token_expiresAt", &["expired_at"]),
        ("psrf_musickey_createtime", &["musickeyCreateTime"]),
        ("euin", &["encryptUin"]),
    ];
    for (target, keys) in login_data_keys {
        let mut value = String::new();
        for k in keys {
            value = value_to_string(data.get(*k));
            if !value.is_empty() {
                break;
            }
        }
        if target == "psrf_musickey_createtime" && value.is_empty() {
            value = chrono::Utc::now().timestamp().to_string();
        }
        if !value.is_empty() {
            updates.push(format!("{target}={value}"));
        }
    }
    if !value_to_string(data.get("loginType")).is_empty() {
        updates.push(format!(
            "tmeLoginType={}",
            value_to_string(data.get("loginType"))
        ));
    }
    Ok(merge_cookie_pairs(raw, &updates))
}

async fn validate_qishui_cookie(cookie: &str) -> Value {
    if !cookie_has_login(
        cookie,
        &["sessionid", "sessionid_ss", "sid_guard", "sid_tt"],
    ) {
        return mk_status(
            "qishui",
            "invalid",
            false,
            "Cookie 缺少汽水登录态，请重新扫码",
            None,
            json!({}),
        );
    }
    match crate::meting::qishui_profile_json(cookie).await {
        Ok(json) => {
            let root = json.get("data").unwrap_or(&json);
            let user = root
                .get("my_info")
                .or_else(|| root.get("myInfo"))
                .or_else(|| root.get("user"))
                .or_else(|| root.get("user_info"))
                .or_else(|| root.get("account"))
                .or_else(|| root.get("me"))
                .or_else(|| json.get("my_info"))
                .or_else(|| json.get("myInfo"))
                .or_else(|| json.get("user"))
                .or_else(|| json.get("user_info"))
                .or_else(|| Some(root));
            let Some(user) = user.filter(|v| v.is_object()) else {
                return mk_status(
                    "qishui",
                    "invalid",
                    false,
                    "汽水 Cookie 已失效，请重新扫码登录",
                    None,
                    json!({}),
                );
            };
            let id = value_to_string(
                user.get("id")
                    .or_else(|| user.get("user_id"))
                    .or_else(|| user.get("uid")),
            );
            let nickname = value_to_string(
                user.get("nickname")
                    .or_else(|| user.get("nick_name"))
                    .or_else(|| user.get("name"))
                    .or_else(|| user.get("douyin_id")),
            );
            if id.is_empty()
                && nickname.is_empty()
                && root.as_object().map(|m| m.is_empty()).unwrap_or(true)
            {
                return mk_status(
                    "qishui",
                    "invalid",
                    false,
                    "汽水 Cookie 已失效，请重新扫码登录",
                    None,
                    json!({}),
                );
            }
            let avatar = value_to_string(
                user.get("avatar_url")
                    .or_else(|| user.get("avatar"))
                    .or_else(|| user.get("larger_avatar_url")),
            );
            let vip_stage = value_to_string(user.get("vip_stage").or_else(|| user.get("vipStage")))
                .to_ascii_lowercase();
            let is_svip = vip_stage.contains("svip")
                || vip_stage.contains("super")
                || vip_stage.contains("超级");
            let is_vip = is_svip
                || matches!(user.get("is_vip"), Some(Value::Bool(true)))
                || vip_stage.contains("vip");
            mk_status(
                "qishui",
                "valid",
                true,
                "Cookie 有效",
                Some(json!({
                    "userId": id,
                    "nickname": if nickname.is_empty() { "汽水用户".to_string() } else { nickname },
                    "avatarUrl": avatar,
                    "vipType": if is_svip { 2 } else if is_vip { 1 } else { 0 },
                    "isVip": is_vip,
                    "isSvip": is_svip,
                })),
                json!({}),
            )
        }
        Err(e) => {
            let lower = e.to_ascii_lowercase();
            if lower.contains("401")
                || lower.contains("403")
                || lower.contains("登录")
                || lower.contains("invalid")
                || lower.contains("cookie")
            {
                mk_status(
                    "qishui",
                    "invalid",
                    false,
                    "汽水 Cookie 已失效，请重新扫码登录",
                    None,
                    json!({"detail": e}),
                )
            } else {
                mk_status(
                    "qishui",
                    "error",
                    false,
                    &format!("汽水 Cookie 验证失败: {e}"),
                    None,
                    json!({}),
                )
            }
        }
    }
}

fn kugou_signature(params: &[(String, String)], salt: &str, body: &str) -> String {
    let mut sorted = params.to_vec();
    sorted.sort_by(|a, b| a.0.cmp(&b.0));
    let serialized = sorted
        .iter()
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("");
    md5_hex(format!("{salt}{serialized}{body}{salt}").as_bytes())
}

async fn validate_kugou_cookie(cookie: &str) -> Value {
    let map = cookie_pairs_map(cookie);
    let token = cookie_get(&map, &["token"]);
    let userid = cookie_get(&map, &["userid", "user_id"]);
    if token.is_empty() || userid.is_empty() {
        return mk_status(
            "kugou",
            "invalid",
            false,
            "酷狗 Cookie 缺少 token 或 userid，请重新扫码",
            None,
            json!({}),
        );
    }
    let profile = kugou_profile(
        cookie_get(&map, &["KUGOU_API_PLATFORM", "kg_platform"])
            .as_str()
            .into(),
    );
    let salt = if profile.name == "standard" {
        "OIlwieks28dk2k092lksi2UIkp"
    } else {
        "LnT6xpN3khm36zse0QzvmgTZ3waWdRSA"
    };
    let dfid = {
        let v = cookie_get(&map, &["dfid", "kg_dfid"]);
        if v.is_empty() { "-".into() } else { v }
    };
    let mid = {
        let v = cookie_get(&map, &["KUGOU_API_MID", "mid", "kg_mid"]);
        if v.is_empty() { "0".into() } else { v }
    };
    let clienttime = chrono::Utc::now().timestamp().to_string();
    let mut params: Vec<(String, String)> = vec![
        ("dfid".into(), dfid.clone()),
        ("mid".into(), mid.clone()),
        ("uuid".into(), "-".into()),
        ("appid".into(), profile.appid.to_string()),
        ("clientver".into(), profile.clientver.to_string()),
        ("clienttime".into(), clienttime.clone()),
        ("token".into(), token),
        ("userid".into(), userid.clone()),
        ("module_id".into(), "51".into()),
    ];
    let sig = kugou_signature(&params, salt, "");
    params.push(("signature".into(), sig));
    let query = params
        .iter()
        .map(|(k, v)| format!("{}={}", k, urlencode(v)))
        .collect::<Vec<_>>()
        .join("&");
    let res = QR_CLIENT
        .get(format!("https://gateway.kugou.com/v1/user_verify?{query}"))
        .header("Accept", "application/json, text/plain, */*")
        .header(
            "User-Agent",
            "Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi",
        )
        .header("dfid", &dfid)
        .header("mid", &mid)
        .header("clienttime", &clienttime)
        .header("kg-rc", "1")
        .header("kg-thash", "5d816a0")
        .header("kg-rec", "1")
        .header("kg-rf", "B9EDA08A64250DEFFBCADDEE00F8F25F")
        .header("x-router", "trackercdngz.kugou.com")
        .header("Cookie", cookie)
        .send()
        .await;
    match res {
        Ok(resp) => {
            let payload: Value = resp.json().await.unwrap_or_else(|_| json!({}));
            let status = payload.get("status").and_then(|v| v.as_i64()).unwrap_or(0);
            let err_code = payload
                .get("errcode")
                .and_then(|v| v.as_i64())
                .or_else(|| payload.get("error_code").and_then(|v| v.as_i64()))
                .unwrap_or(0);
            let auth_ok = payload
                .pointer("/data/auth")
                .and_then(|v| v.as_bool())
                .unwrap_or(false)
                || payload
                    .pointer("/data/auth")
                    .and_then(|v| v.as_str())
                    .map(|s| !s.is_empty())
                    .unwrap_or(false);
            if status == 1 && auth_ok {
                mk_status(
                    "kugou",
                    "valid",
                    true,
                    "Cookie 有效",
                    Some(json!({
                        "userId": userid,
                        "nickname": "酷狗用户",
                        "avatarUrl": "",
                        "kugouPlatform": profile.name,
                    })),
                    json!({}),
                )
            } else if matches!(err_code, 20018 | 35005 | 20028) || status == 0 {
                let msg = payload
                    .get("error_msg")
                    .and_then(|v| v.as_str())
                    .or_else(|| payload.get("errmsg").and_then(|v| v.as_str()))
                    .or_else(|| payload.get("error").and_then(|v| v.as_str()))
                    .unwrap_or("酷狗登录校验未通过，请重新扫码登录");
                mk_status(
                    "kugou",
                    "invalid",
                    false,
                    msg,
                    None,
                    json!({"code": err_code}),
                )
            } else {
                mk_status(
                    "kugou",
                    "error",
                    false,
                    "酷狗 Cookie 校验返回异常",
                    None,
                    json!({"status": status}),
                )
            }
        }
        Err(e) => mk_status(
            "kugou",
            "error",
            false,
            &format!("酷狗状态检测失败: {e}"),
            None,
            json!({}),
        ),
    }
}

async fn validate_platform_cookie(platform: &str, cookie: &str) -> Value {
    match platform {
        "netease" => validate_netease_cookie(cookie).await,
        "tencent" => validate_tencent_cookie(cookie).await,
        "kugou" => validate_kugou_cookie(cookie).await,
        "qishui" => validate_qishui_cookie(cookie).await,
        _ => mk_status(platform, "error", false, "不支持的平台", None, json!({})),
    }
}

const KG_STD_PUB_B64: &str = "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDIAG7QOELSYoIJvTFJhMpe1s/gbjDJX51HBNnEl5HXqTW6lQ7LC8jr9fWZTwusknp+sVGzwd40MwP6U5yDE27M/X1+UR4tvOGOqp94TJtQ1EPnWGWXngpeIW5GxoQGao1rmYWAu6oi1z9XkChrsUdC6DJE5E221wf/4WLFxwAtRQIDAQAB";
const KG_LITE_PUB_B64: &str = "MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDECi0Np2UR87scwrvTr72L6oO01rBbbBPriSDFPxr3Z5syug0O24QyQO8bg27+0+4kBzTBTBOZ/WWU0WryL1JSXRTXLgFVxtzIY41Pe7lPOgsfTCn5kZcvKhYKJesKnnJDNr5/abvTGf+rHG3YRwsCHcQ08/q6ifSioBszvb3QiwIDAQAB";
const KG_LITE_TOKEN_KEY: &str = "c24f74ca2820225badc01946dba4fdf7";
const KG_LITE_TOKEN_IV: &str = "adc01946dba4fdf7";
const KG_STD_TOKEN_KEY: &str = "90b8382a1bb4ccdcf063102053fd75b8";
const KG_STD_TOKEN_IV: &str = "f063102053fd75b8";
const KG_LITE_T2_KEY: &str = "fd14b35e3f81af3817a20ae7adae7020";
const KG_LITE_T2_IV: &str = "17a20ae7adae7020";
const KG_LITE_T1_KEY: &str = "5e4ef500e9597fe004bd09a46d8add98";
const KG_LITE_T1_IV: &str = "04bd09a46d8add98";

fn der_read_tlv(data: &[u8], pos: usize) -> Option<(u8, usize, usize)> {
    let tag = *data.get(pos)?;
    let mut p = pos + 1;
    let first = *data.get(p)?;
    p += 1;
    let len = if first & 0x80 == 0 {
        first as usize
    } else {
        let count = (first & 0x7f) as usize;
        let mut len = 0usize;
        for _ in 0..count {
            len = (len << 8) | (*data.get(p)? as usize);
            p += 1;
        }
        len
    };
    Some((tag, p, p.saturating_add(len)))
}

fn kg_random_string(len: usize) -> String {
    const ALPHABET: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    use rand::RngCore;
    let mut buf = vec![0u8; len];
    rand::rng().fill_bytes(&mut buf);
    buf.into_iter()
        .map(|b| ALPHABET[(b as usize) % ALPHABET.len()] as char)
        .collect()
}

fn aes256_cbc_pkcs7(key: &[u8], iv: &[u8], data: &[u8]) -> Vec<u8> {
    let cipher = Aes256::new(GenericArray::from_slice(key));
    let mut prev = [0u8; 16];
    prev.copy_from_slice(iv);
    let mut plain = data.to_vec();
    let pad = 16 - (plain.len() % 16);
    plain.extend(std::iter::repeat_n(pad as u8, pad));
    let mut out = Vec::with_capacity(plain.len());
    for chunk in plain.chunks(16) {
        let mut block = GenericArray::clone_from_slice(chunk);
        for i in 0..16 {
            block[i] ^= prev[i];
        }
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(&block);
        prev.copy_from_slice(&block);
    }
    out
}

fn aes256_cbc_decrypt_pkcs7(key: &[u8], iv: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    if data.len() % 16 != 0 || data.is_empty() {
        return None;
    }
    let cipher = Aes256::new(GenericArray::from_slice(key));
    let mut prev = [0u8; 16];
    prev.copy_from_slice(iv);
    let mut out = Vec::with_capacity(data.len());
    for chunk in data.chunks(16) {
        let mut block = GenericArray::clone_from_slice(chunk);
        cipher.decrypt_block(&mut block);
        let mut plain = [0u8; 16];
        for i in 0..16 {
            plain[i] = block[i] ^ prev[i];
        }
        out.extend_from_slice(&plain);
        prev.copy_from_slice(chunk);
    }
    let pad = *out.last()? as usize;
    if pad == 0 || pad > 16 || pad > out.len() {
        return None;
    }
    out.truncate(out.len() - pad);
    Some(out)
}

fn kg_rsa_encrypt(data: &str, profile_name: &str) -> Result<String, String> {
    let b64 = if profile_name == "standard" {
        KG_STD_PUB_B64
    } else {
        KG_LITE_PUB_B64
    };
    let der = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("酷狗公钥解码失败: {e}"))?;
    let (_, outer_start, _) =
        der_read_tlv(&der, 0).ok_or_else(|| "酷狗公钥格式无效".to_string())?;
    let (_, _, alg_end) =
        der_read_tlv(&der, outer_start).ok_or_else(|| "酷狗公钥格式无效".to_string())?;
    let (_, bit_start, bit_end) =
        der_read_tlv(&der, alg_end).ok_or_else(|| "酷狗公钥格式无效".to_string())?;
    let bit = &der[bit_start..bit_end];
    if bit.len() < 2 {
        return Err("酷狗公钥格式无效".into());
    }
    let rsa_seq = &bit[1..];
    let (_, seq_start, _) =
        der_read_tlv(rsa_seq, 0).ok_or_else(|| "酷狗公钥格式无效".to_string())?;
    let (_, mod_start, mod_end) =
        der_read_tlv(rsa_seq, seq_start).ok_or_else(|| "酷狗公钥格式无效".to_string())?;
    let (_, exp_start, exp_end) =
        der_read_tlv(rsa_seq, mod_end).ok_or_else(|| "酷狗公钥格式无效".to_string())?;
    let mut modulus = &rsa_seq[mod_start..mod_end];
    if modulus.first() == Some(&0) {
        modulus = &modulus[1..];
    }
    let exponent = &rsa_seq[exp_start..exp_end];
    let raw = data.as_bytes();
    if raw.len() > modulus.len() {
        return Err("酷狗 RSA 待加密数据过长".into());
    }
    let mut padded = vec![0u8; modulus.len()];
    padded[..raw.len()].copy_from_slice(raw);
    let n = BigUint::from_bytes_be(modulus);
    let e = BigUint::from_bytes_be(exponent);
    let m = BigUint::from_bytes_be(&padded);
    let c = m.modpow(&e, &n);
    Ok(format!("{:0width$x}", c, width = modulus.len() * 2))
}

fn kg_aes_encrypt(
    data: &str,
    key: Option<&str>,
    iv: Option<&str>,
) -> Result<(String, String), String> {
    let (key_str, iv_str, temp_key) = match (key, iv) {
        (Some(k), Some(v)) => (k.to_string(), v.to_string(), String::new()),
        _ => {
            let temp = key
                .map(String::from)
                .unwrap_or_else(|| kg_random_string(16));
            let digest = md5_hex(temp.as_bytes());
            let k = digest.chars().take(32).collect::<String>();
            let v = k[k.len() - 16..].to_string();
            (k, v, temp)
        }
    };
    let key_bytes = key_str.as_bytes();
    let iv_bytes = iv_str.as_bytes();
    if key_bytes.len() != 32 || iv_bytes.len() != 16 {
        return Err("酷狗 AES 密钥长度无效".into());
    }
    let encrypted = aes256_cbc_pkcs7(key_bytes, iv_bytes, data.as_bytes());
    Ok((hex::encode(encrypted), temp_key))
}

fn kg_aes_decrypt(hex_data: &str, temp_key: &str) -> Result<String, String> {
    let digest = md5_hex(temp_key.as_bytes());
    let key = digest.chars().take(32).collect::<String>();
    let iv = &key[key.len() - 16..];
    let data = hex::decode(hex_data.trim()).map_err(|e| format!("酷狗密文解码失败: {e}"))?;
    let plain = aes256_cbc_decrypt_pkcs7(key.as_bytes(), iv.as_bytes(), &data)
        .ok_or_else(|| "酷狗密文解密失败".to_string())?;
    Ok(String::from_utf8_lossy(&plain).to_string())
}

fn kugou_profile_salt(profile: KugouProfile) -> &'static str {
    if profile.name == "standard" {
        "OIlwieks28dk2k092lksi2UIkp"
    } else {
        "LnT6xpN3khm36zse0QzvmgTZ3waWdRSA"
    }
}

async fn kugou_api_request(
    profile: KugouProfile,
    map: &HashMap<String, String>,
    raw_cookie: &str,
    method: &str,
    path: &str,
    extra_params: &[(String, String)],
    body_text: Option<&str>,
    router: &str,
) -> Result<Value, String> {
    let dfid = {
        let v = cookie_get(map, &["dfid", "kg_dfid"]);
        if v.is_empty() { "-".into() } else { v }
    };
    let mid = {
        let v = cookie_get(map, &["KUGOU_API_MID", "mid", "kg_mid"]);
        if v.is_empty() { "0".into() } else { v }
    };
    let clienttime = chrono::Utc::now().timestamp().to_string();
    let mut params: Vec<(String, String)> = vec![
        ("dfid".into(), dfid.clone()),
        ("mid".into(), mid.clone()),
        ("uuid".into(), "-".into()),
        ("appid".into(), profile.appid.to_string()),
        ("clientver".into(), profile.clientver.to_string()),
        ("clienttime".into(), clienttime.clone()),
    ];
    let token = cookie_get(map, &["token"]);
    let userid = cookie_get(map, &["userid", "user_id"]);
    if !token.is_empty() {
        params.push(("token".into(), token));
    }
    if !userid.is_empty() {
        params.push(("userid".into(), userid));
    }
    for (k, v) in extra_params {
        params.push((k.clone(), v.clone()));
    }
    let sig = kugou_signature(
        &params,
        kugou_profile_salt(profile),
        body_text.unwrap_or(""),
    );
    params.push(("signature".into(), sig));
    let query = params
        .iter()
        .map(|(k, v)| format!("{}={}", k, urlencode(v)))
        .collect::<Vec<_>>()
        .join("&");
    let url = format!("https://gateway.kugou.com{path}?{query}");
    let mut req = QR_CLIENT
        .request(
            method.parse().map_err(|_| "酷狗请求方法无效".to_string())?,
            &url,
        )
        .header("Accept", "application/json, text/plain, */*")
        .header(
            "User-Agent",
            "Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi",
        )
        .header("dfid", &dfid)
        .header("mid", &mid)
        .header("clienttime", &clienttime)
        .header("kg-rc", "1")
        .header("kg-thash", "5d816a0")
        .header("kg-rec", "1")
        .header("kg-rf", "B9EDA08A64250DEFFBCADDEE00F8F25F")
        .header("x-router", router)
        .header("Cookie", raw_cookie);
    if let Some(body) = body_text {
        req = req
            .header("Content-Type", "application/json")
            .body(body.to_string());
    }
    let resp = req
        .send()
        .await
        .map_err(|e| format!("酷狗接口请求失败: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("酷狗接口返回 {}", resp.status().as_u16()));
    }
    resp.json::<Value>()
        .await
        .map_err(|e| format!("酷狗响应无效: {e}"))
}

async fn refresh_kugou_cookie(raw: &str) -> Result<String, String> {
    let map = cookie_pairs_map(raw);
    let token = cookie_get(&map, &["token"]);
    let userid = cookie_get(&map, &["userid", "user_id"]);
    if token.is_empty() || userid.is_empty() {
        return Err("酷狗 Cookie 缺少 token 或 userid，无法刷新".into());
    }
    let plat_raw = cookie_get(&map, &["KUGOU_API_PLATFORM", "kg_platform"]);
    let profile = kugou_profile(if plat_raw.is_empty() {
        None
    } else {
        Some(plat_raw.as_str())
    });
    let is_lite = profile.name == "lite";
    let guid = {
        let v = cookie_get(&map, &["KUGOU_API_GUID"]);
        if v.is_empty() {
            md5_hex(uuid::Uuid::new_v4().to_string().as_bytes())
        } else {
            v
        }
    };
    let mid = {
        let v = cookie_get(&map, &["KUGOU_API_MID"]);
        if v.is_empty() {
            let h = md5_hex(guid.as_bytes());
            u128::from_str_radix(&h, 16)
                .map(|x| x.to_string())
                .unwrap_or_else(|_| "0".into())
        } else {
            v
        }
    };
    let dev = {
        let v = cookie_get(&map, &["KUGOU_API_DEV"]);
        if v.is_empty() {
            kg_random_string(10).to_ascii_uppercase()
        } else {
            v
        }
    };
    let mac = {
        let v = cookie_get(&map, &["KUGOU_API_MAC"]);
        if v.is_empty() {
            "02:00:00:00:00:00".into()
        } else {
            v
        }
    };
    let dfid = {
        let v = cookie_get(&map, &["dfid", "kg_dfid"]);
        if v.is_empty() { "-".into() } else { v }
    };
    let date_now = chrono::Utc::now().timestamp_millis();
    let clienttime = date_now / 1000;
    let p3 = kg_aes_encrypt(
        &json!({"clienttime": clienttime, "token": token}).to_string(),
        Some(if is_lite {
            KG_LITE_TOKEN_KEY
        } else {
            KG_STD_TOKEN_KEY
        }),
        Some(if is_lite {
            KG_LITE_TOKEN_IV
        } else {
            KG_STD_TOKEN_IV
        }),
    )?
    .0;
    let (params_str, params_key) = kg_aes_encrypt("{}", None, None)?;
    let pk = kg_rsa_encrypt(
        &json!({"clienttime_ms": date_now, "key": params_key}).to_string(),
        profile.name,
    )?;
    let mut body = json!({
        "dfid": dfid,
        "p3": p3,
        "plat": 1,
        "t3": "MCwwLDAsMCwwLDAsMCwwLDA=",
        "pk": pk,
        "params": params_str,
        "userid": userid,
        "clienttime_ms": date_now,
    });
    if is_lite {
        let t1_old = cookie_get(&map, &["t1"]);
        let t1 = kg_aes_encrypt(
            &format!(
                "{}|{}",
                if t1_old.is_empty() { "" } else { &t1_old },
                date_now
            ),
            Some(KG_LITE_T1_KEY),
            Some(KG_LITE_T1_IV),
        )?
        .0;
        let t2 = kg_aes_encrypt(
            &format!("{guid}|0f607264fc6318a92b9e13c65db7cd3c|{mac}|{dev}|{date_now}"),
            Some(KG_LITE_T2_KEY),
            Some(KG_LITE_T2_IV),
        )?
        .0;
        body["t1"] = json!(t1);
        body["t2"] = json!(t2);
        body["dev"] = json!(dev);
    } else {
        body["t1"] = json!(0);
        body["t2"] = json!(0);
    }
    let body_text = body.to_string();
    let res = kugou_api_request(
        profile,
        &map,
        raw,
        "POST",
        "/v5/login_by_token",
        &[],
        Some(&body_text),
        "login.user.kugou.com",
    )
    .await?;
    let status = res.get("status").and_then(|v| v.as_i64()).unwrap_or(0);
    let mut data = res.get("data").cloned().unwrap_or_else(|| json!({}));
    if status != 1 || !data.is_object() {
        let msg = res
            .get("error_msg")
            .and_then(|v| v.as_str())
            .or_else(|| res.get("errmsg").and_then(|v| v.as_str()))
            .or_else(|| res.get("error").and_then(|v| v.as_str()))
            .or_else(|| res.get("msg").and_then(|v| v.as_str()))
            .unwrap_or("酷狗 Token 刷新失败");
        return Err(msg.to_string());
    }
    if let Some(secu) = data.get("secu_params").and_then(|v| v.as_str()) {
        let secu = secu.trim();
        if !secu.is_empty() {
            if let Ok(decrypted) = kg_aes_decrypt(secu, &params_key) {
                if let Ok(Value::Object(obj)) = serde_json::from_str::<Value>(decrypted.trim()) {
                    if let Some(target) = data.as_object_mut() {
                        for (k, v) in obj {
                            target.insert(k, v);
                        }
                    }
                } else if !decrypted.trim().is_empty() {
                    data["token"] = json!(decrypted.trim());
                }
            }
        }
    }
    let next_token = value_to_string(data.get("token"));
    if next_token.is_empty() {
        return Err("酷狗 Token 刷新成功但未返回新 token".into());
    }
    let mut merged = map.clone();
    merged.insert("token".into(), next_token.clone());
    if !userid.is_empty() {
        merged.insert("userid".into(), userid);
    }
    merged.insert("KUGOU_API_PLATFORM".into(), profile.name.into());
    merged.insert("KUGOU_API_GUID".into(), guid);
    merged.insert("KUGOU_API_MID".into(), mid);
    merged.insert("KUGOU_API_DEV".into(), dev);
    merged.insert("KUGOU_API_MAC".into(), mac);
    merged.insert("dfid".into(), dfid);
    for key in ["t1", "vip_type", "vip_token"] {
        if let Some(v) = data.get(key) {
            let text = match v {
                Value::String(s) => s.trim().to_string(),
                Value::Number(n) => n.to_string(),
                _ => String::new(),
            };
            if !text.is_empty() {
                merged.insert(key.to_string(), text);
            }
        }
    }
    if next_token != token {
        merged.remove("auth");
    }
    Ok(merged
        .into_iter()
        .filter(|(k, v)| !k.is_empty() && !k.starts_with("__") && !v.is_empty())
        .map(|(k, v)| format!("{k}={v}"))
        .collect::<Vec<_>>()
        .join("; "))
}

async fn maintain_platform(ctx: &AppCtx, platform: &'static str) -> Value {
    let cookie = read_theme_cookie(ctx, platform);
    if cookie.is_empty() {
        let status = mk_status(
            platform,
            "unconfigured",
            false,
            "未配置，请扫码登录",
            None,
            json!({}),
        );
        save_auth_status(ctx, platform, &status);
        return status;
    }
    let prev_status = active_cfg(ctx)
        .get("musicAuthStatus")
        .and_then(|m| m.get(platform))
        .cloned();
    let mut result = validate_platform_cookie(platform, &cookie).await;
    if platform == "tencent" && result.get("status").and_then(|v| v.as_str()) == Some("invalid") {
        match refresh_tencent_cookie(&cookie).await {
            Ok(new_cookie) => {
                if let Err(e) = save_theme_cookie(ctx, "tencent", &new_cookie) {
                    result["refreshError"] = json!(e);
                } else {
                    result = validate_tencent_cookie(&new_cookie).await;
                    result["refreshed"] = json!(true);
                    result["refreshedAt"] = json!(now_ms());
                    if result.get("status").and_then(|v| v.as_str()) == Some("invalid") {
                        result["message"] = json!("自动续期后 Cookie 仍无效，请重新扫码登录");
                    }
                }
            }
            Err(e) => {
                result["refreshError"] = json!(e);
            }
        }
    } else if platform == "tencent"
        && result.get("status").and_then(|v| v.as_str()) == Some("valid")
    {
        let map = cookie_pairs_map(&cookie);
        if tencent_cookie_age_secs(&map)
            .map(|age| age > 48 * 3600)
            .unwrap_or(false)
        {
            if let Ok(new_cookie) = refresh_tencent_cookie(&cookie).await {
                if save_theme_cookie(ctx, "tencent", &new_cookie).is_ok() {
                    result = validate_tencent_cookie(&new_cookie).await;
                    result["refreshed"] = json!(true);
                    result["refreshedAt"] = json!(now_ms());
                }
            }
        }
    } else if platform == "kugou" {
        let now = now_ms();
        let token_updated = prev_status
            .as_ref()
            .and_then(|s| s.get("tokenUpdatedAt"))
            .and_then(|v| v.as_i64())
            .unwrap_or(now);
        let invalid = result.get("status").and_then(|v| v.as_str()) == Some("invalid");
        let proactive = now - token_updated > 12 * 3600 * 1000;
        if invalid || proactive {
            match refresh_kugou_cookie(&cookie).await {
                Ok(new_cookie) => match save_theme_cookie(ctx, "kugou", &new_cookie) {
                    Ok(()) => {
                        result = validate_kugou_cookie(&new_cookie).await;
                        result["refreshed"] = json!(true);
                        result["refreshedAt"] = json!(now);
                        result["tokenUpdatedAt"] = json!(now);
                        if result.get("status").and_then(|v| v.as_str()) == Some("invalid") {
                            result["message"] = json!("自动续期后 Cookie 仍无效，请重新扫码登录");
                        }
                    }
                    Err(e) => {
                        result["refreshError"] = json!(e);
                    }
                },
                Err(e) => {
                    result["refreshError"] = json!(e);
                }
            }
        } else {
            result["tokenUpdatedAt"] = json!(token_updated);
        }
    }
    save_auth_status(ctx, platform, &result);
    result
}

async fn maintain_all_statuses(ctx: &AppCtx) -> Value {
    for platform in ["netease", "tencent", "kugou", "qishui"] {
        let _ = maintain_platform(ctx, platform).await;
    }
    collect_auth_statuses(ctx)
}

fn spawn_validate(ctx: AppCtx, platform: &'static str) {
    if let Ok(handle) = tokio::runtime::Handle::try_current() {
        handle.spawn(async move {
            let _ = maintain_platform(&ctx, platform).await;
        });
    }
}

pub fn spawn_cookie_monitor(ctx: AppCtx) {
    let Ok(handle) = tokio::runtime::Handle::try_current() else {
        return;
    };
    handle.spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let _ = maintain_all_statuses(&ctx).await;
        let mut tick = tokio::time::interval(Duration::from_secs(1800));
        tick.tick().await;
        loop {
            tick.tick().await;
            let _ = maintain_all_statuses(&ctx).await;
        }
    });
}

pub async fn qr_status(State(ctx): State<AppCtx>, headers: HeaderMap) -> ApiResult {
    require_role(&ctx, &headers, false, &["admin", "editor"])?;
    Ok(ok(collect_auth_statuses(&ctx)))
}

pub async fn qr_refresh(State(ctx): State<AppCtx>, headers: HeaderMap, body: Bytes) -> ApiResult {
    require_role(&ctx, &headers, true, &["admin", "editor"])?;
    let body = parse_body(&body)?;
    let platform = body
        .get("platform")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if !platform.is_empty() {
        let p: &'static str = match platform.as_str() {
            "netease" => "netease",
            "tencent" => "tencent",
            "kugou" => "kugou",
            "qishui" => "qishui",
            _ => return Err(err(400, "不支持的扫码平台")),
        };
        let _ = maintain_platform(&ctx, p).await;
    } else {
        for p in ["netease", "tencent", "kugou", "qishui"] {
            let _ = maintain_platform(&ctx, p).await;
        }
    }
    Ok(ok(collect_auth_statuses(&ctx)))
}

#[cfg(test)]
mod kg_crypto_probe_tests {
    use super::*;

    #[test]
    fn kugou_crypto_parity() {
        assert_eq!(
            kg_rsa_encrypt(
                r#"{"clienttime_ms":1700000000000,"key":"0123456789abcdef"}"#,
                "standard"
            )
            .unwrap(),
            "a5c5f524fe036b805775e8da49ff0a74550ef66002642911cf47b998f14426e5b93d2c0d436becb0ad5b9f28d2c1ac440d05e5d57cf010fbcd9c712cc431e7e9a9a49a457f5037c505f77d687eaaee661bf2c2ca65e99e339737b8982ca355e7271e79b91d2707fad80ba0d0d953d60be69588dea833a3517af9c74b86f278ed"
        );
        assert_eq!(
            kg_rsa_encrypt(
                r#"{"clienttime_ms":1700000000000,"key":"0123456789abcdef"}"#,
                "lite"
            )
            .unwrap(),
            "890a832ed3809a3e6811d145b0869ac77c483f75f16f9895414192c366e36d7bc18a09a3721511e0f4bf16dce57ef011633ce0d7a32efcc7e80f1d9689cfcfb58bda36200c78f2821176a4ba32200002cb7baf5fb23bae125f439ecbaea84ee7fd4b107605d0b15e4844e6316dc3ba29caae053dd6a6a42e982dd25fc96a6a06"
        );
        let (cipher, _) = kg_aes_encrypt(
            r#"{"clienttime":1700000000,"token":"lite-token"}"#,
            Some("c24f74ca2820225badc01946dba4fdf7"),
            Some("adc01946dba4fdf7"),
        )
        .unwrap();
        assert_eq!(
            cipher,
            "8cf37af717d09934ee6ed8faea07ba7163e8b1a89d82e00c04249d4c4acbf758c3de4123f39d446547d560eb57ce50ab"
        );
        let (auto, key) = kg_aes_encrypt(r#"{"token":"abc123","userid":42}"#, None, None).unwrap();
        assert_eq!(
            kg_aes_decrypt(&auto, &key).unwrap(),
            r#"{"token":"abc123","userid":42}"#
        );
    }
}
