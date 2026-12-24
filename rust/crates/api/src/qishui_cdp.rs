//! 汽水音乐登录专用隔离浏览器（CDP）：本地 Chrome/Chromium + OpenMusic 安全组件资产。
//! 每个扫码会话独立进程与临时用户目录，负责执行 bdms.js 签名并维护 Passport Cookie。

use base64::Engine as _;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tokio::process::{Child, Command};
use tokio::sync::{mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

const QISHUI_UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) SodaMusic/3.2.1 Chrome/136.0.7103.59 Electron/36.4.0 Safari/537.36";

pub struct QishuiResponse {
    pub status: u16,
    pub body: String,
    pub response_url: String,
    pub headers: String,
    pub cookies: Vec<(String, String)>,
}

struct Cmd {
    payload: Value,
    resp: Option<oneshot::Sender<Result<Value, String>>>,
}

#[derive(Clone)]
struct Cdp {
    tx: mpsc::UnboundedSender<Cmd>,
}

impl Cdp {
    async fn call(
        &self,
        method: &str,
        params: Value,
        session: Option<&str>,
    ) -> Result<Value, String> {
        let (tx, rx) = oneshot::channel();
        let mut payload = json!({"method": method});
        if !params.is_null() {
            payload["params"] = params;
        }
        if let Some(session_id) = session {
            payload["sessionId"] = json!(session_id);
        }
        self.tx
            .send(Cmd {
                payload,
                resp: Some(tx),
            })
            .map_err(|_| "CDP 连接已断开".to_string())?;
        tokio::time::timeout(Duration::from_secs(120), rx)
            .await
            .map_err(|_| "CDP 命令超时".to_string())?
            .map_err(|_| "CDP 连接已断开".to_string())?
    }
}

async fn cdp_actor(
    ws: tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    mut rx: mpsc::UnboundedReceiver<Cmd>,
    bdms_b64: Arc<String>,
) {
    let (mut sink, mut stream) = ws.split();
    let mut pending: HashMap<u64, oneshot::Sender<Result<Value, String>>> = HashMap::new();
    let mut next_id = 1u64;
    loop {
        tokio::select! {
            incoming = stream.next() => {
                let Some(msg) = incoming else { break; };
                let text = match msg {
                    Ok(Message::Text(t)) => t.to_string(),
                    Ok(Message::Binary(b)) => String::from_utf8_lossy(&b).to_string(),
                    Ok(Message::Close(_)) | Err(_) => break,
                    _ => continue,
                };
                let Ok(value) = serde_json::from_str::<Value>(&text) else { continue; };
                if let Some(id) = value.get("id").and_then(|v| v.as_u64()) {
                    if let Some(tx) = pending.remove(&id) {
                        if let Some(error) = value.get("error") {
                            let msg = error.get("message").and_then(|v| v.as_str()).unwrap_or("CDP 命令失败");
                            let _ = tx.send(Err(msg.to_string()));
                        } else {
                            let _ = tx.send(Ok(value.get("result").cloned().unwrap_or_else(|| json!({}))));
                        }
                    } else if let Some(error) = value.get("error") {
                        tracing::warn!(error = %error, "CDP 内部命令返回错误");
                    }
                } else if value.get("method").and_then(|v| v.as_str()) == Some("Runtime.exceptionThrown") {
                    tracing::warn!(details = ?value.get("params"), "汽水安全组件脚本异常");
                } else if value.get("method").and_then(|v| v.as_str()) == Some("Fetch.requestPaused") {
                    let params = value.get("params").cloned().unwrap_or_else(|| json!({}));
                    let request_session = value.get("sessionId").and_then(|v| v.as_str()).map(String::from);
                    let request_id = params.get("requestId").cloned().unwrap_or(Value::Null);
                    let url = params.pointer("/request/url").and_then(|v| v.as_str()).unwrap_or("");
                    let is_bdms = url.to_ascii_lowercase().contains("bdms.js");
                    if is_bdms {
                        tracing::info!(url = %url, "qishui bdms.js 请求已拦截，使用本地安全组件");
                    }
                    let cmd_payload = if is_bdms {
                        json!({
                            "method": "Fetch.fulfillRequest",
                            "params": {
                                "requestId": request_id,
                                "responseCode": 200,
                                "responseHeaders": [
                                    {"name": "Content-Type", "value": "text/javascript; charset=utf-8"},
                                    {"name": "Access-Control-Allow-Origin", "value": "*"}
                                ],
                                "body": *bdms_b64,
                            }
                        })
                    } else {
                        json!({
                            "method": "Fetch.continueRequest",
                            "params": {"requestId": request_id}
                        })
                    };
                    let id = next_id;
                    next_id += 1;
                    let mut payload = cmd_payload;
                    payload["id"] = json!(id);
                    if let Some(session_id) = request_session {
                        payload["sessionId"] = json!(session_id);
                    }
                    let _ = sink.send(Message::Text(payload.to_string().into())).await;
                }
            }
            cmd = rx.recv() => {
                let Some(cmd) = cmd else { break; };
                let id = next_id;
                next_id += 1;
                let mut payload = cmd.payload;
                payload["id"] = json!(id);
                if let Some(resp) = cmd.resp {
                    pending.insert(id, resp);
                }
                if sink.send(Message::Text(payload.to_string().into())).await.is_err() {
                    break;
                }
            }
        }
    }
    for (_, tx) in pending {
        let _ = tx.send(Err("CDP 连接已断开".to_string()));
    }
}

fn find_chrome() -> Option<PathBuf> {
    let candidates = [
        std::env::var("QISHUI_CHROMIUM_PATH").ok(),
        std::env::var("PUPPETEER_EXECUTABLE_PATH").ok(),
        std::env::var("CHROME_PATH").ok(),
        Some("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome".into()),
        Some("/Applications/Chromium.app/Contents/MacOS/Chromium".into()),
        Some("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge".into()),
        Some("/usr/bin/chromium".into()),
        Some("/usr/bin/chromium-browser".into()),
        Some("/usr/bin/google-chrome".into()),
        Some("/usr/bin/google-chrome-stable".into()),
    ];
    candidates
        .into_iter()
        .flatten()
        .map(PathBuf::from)
        .find(|p| p.is_file())
}

pub struct QishuiBrowser {
    child: Child,
    profile_dir: PathBuf,
    cdp: Cdp,
    session_id: String,
}

impl QishuiBrowser {
    pub async fn launch(host_url: &str, bdms_path: &Path) -> Result<Self, String> {
        let chrome = find_chrome().ok_or_else(|| {
            "未找到 Chrome/Chromium，请安装 Chrome 或设置 QISHUI_CHROMIUM_PATH".to_string()
        })?;
        let profile_dir =
            std::env::temp_dir().join(format!("lill-qishui-{}", uuid::Uuid::new_v4().simple()));
        tokio::fs::create_dir_all(&profile_dir)
            .await
            .map_err(|e| format!("创建汽水签名临时目录失败: {e}"))?;
        let mut cmd = Command::new(&chrome);
        cmd.arg("--headless=new")
            .arg("--no-sandbox")
            .arg("--disable-setuid-sandbox")
            .arg("--disable-dev-shm-usage")
            .arg("--disable-gpu")
            .arg("--disable-extensions")
            .arg("--disable-background-networking")
            .arg("--disable-sync")
            .arg("--disable-default-apps")
            .arg("--disable-component-update")
            .arg("--renderer-process-limit=1")
            .arg("--disable-web-security")
            .arg("--disable-features=IsolateOrigins,site-per-process,BlockThirdPartyCookies,ThirdPartyStoragePartitioning")
            .arg("--disable-third-party-cookies")
            .arg("--remote-debugging-port=0")
            .arg("--remote-allow-origins=*")
            .arg(format!("--user-data-dir={}", profile_dir.display()))
            .arg("--no-first-run")
            .arg("--no-default-browser-check")
            .arg("about:blank")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        let mut child = cmd.spawn().map_err(|e| format!("启动 Chrome 失败: {e}"))?;
        let port_file = profile_dir.join("DevToolsActivePort");
        let mut port: Option<u16> = None;
        let mut ws_path = String::new();
        for _ in 0..200 {
            if let Ok(text) = tokio::fs::read_to_string(&port_file).await {
                let mut lines = text.lines();
                if let (Some(p), Some(w)) = (lines.next(), lines.next()) {
                    if let Ok(n) = p.trim().parse::<u16>() {
                        port = Some(n);
                        ws_path = w.trim().to_string();
                        break;
                    }
                }
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
        let port = port.ok_or_else(|| "Chrome 启动超时（未生成调试端口）".to_string())?;
        let ws_url = format!("ws://127.0.0.1:{port}{ws_path}");
        let (ws, _) = tokio_tungstenite::connect_async(&ws_url)
            .await
            .map_err(|e| format!("连接 Chrome 调试端口失败: {e}"))?;
        let bdms_bytes = tokio::fs::read(bdms_path)
            .await
            .map_err(|e| format!("读取汽水安全组件失败: {e}"))?;
        let bdms_b64 = Arc::new(base64::engine::general_purpose::STANDARD.encode(bdms_bytes));
        let (tx, rx) = mpsc::unbounded_channel();
        tokio::spawn(cdp_actor(ws, rx, bdms_b64));
        let cdp = Cdp { tx };
        let target = cdp
            .call("Target.createTarget", json!({"url": "about:blank"}), None)
            .await?;
        let target_id = target
            .get("targetId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if target_id.is_empty() {
            return Err("创建汽水签名页面失败".into());
        }
        let attach = cdp
            .call(
                "Target.attachToTarget",
                json!({"targetId": target_id, "flatten": true}),
                None,
            )
            .await?;
        let session_id = attach
            .get("sessionId")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if session_id.is_empty() {
            return Err("连接汽水签名页面失败".into());
        }
        let _ = cdp
            .call("Network.enable", json!({}), Some(&session_id))
            .await?;
        let _ = cdp
            .call("Page.enable", json!({}), Some(&session_id))
            .await?;
        let _ = cdp
            .call("Runtime.enable", json!({}), Some(&session_id))
            .await?;
        let _ = cdp
            .call(
                "Fetch.enable",
                json!({"patterns": [{"urlPattern": "*bdms.js*", "requestStage": "Request"}]}),
                Some(&session_id),
            )
            .await?;
        let _ = cdp
            .call(
                "Network.setUserAgentOverride",
                json!({"userAgent": QISHUI_UA}),
                Some(&session_id),
            )
            .await?;
        cdp.call("Page.navigate", json!({"url": host_url}), Some(&session_id))
            .await?;
        let mut ready = false;
        for _ in 0..160 {
            tokio::time::sleep(Duration::from_millis(200)).await;
            if let Ok(res) = cdp
                .call(
                    "Runtime.evaluate",
                    json!({"expression": "Boolean(window.bdms && window.__qishuiRequest)", "returnByValue": true}),
                    Some(&session_id),
                )
                .await
            {
                if res.pointer("/result/value").and_then(|v| v.as_bool()) == Some(true) {
                    ready = true;
                    break;
                }
            }
        }
        if !ready {
            let diag = cdp
                .call(
                    "Runtime.evaluate",
                    json!({
                        "expression": "JSON.stringify({href:location.href,ready:document.readyState,bdms:typeof window.bdms,glue:window._sdkGlueVersionMap||null,trace:(window.__qishuiSecurityTrace||[]).slice(-12),scripts:Array.from(document.scripts).map(s=>s.src||'inline'),html:(document.body?document.body.innerText:'').slice(0,300)})",
                        "returnByValue": true
                    }),
                    Some(&session_id),
                )
                .await
                .ok()
                .and_then(|v| v.pointer("/result/value").and_then(|x| x.as_str()).map(String::from))
                .unwrap_or_else(|| "无页面诊断".into());
            tracing::warn!(diag = %diag, "汽水安全组件初始化失败");
            let _ = child.start_kill();
            let _ = tokio::fs::remove_dir_all(&profile_dir).await;
            return Err(format!("汽水安全组件初始化失败: {diag}"));
        }
        Ok(Self {
            child,
            profile_dir,
            cdp,
            session_id,
        })
    }

    pub async fn set_storage(&self, pairs: &[(&str, &str)]) -> Result<(), String> {
        let mut map = serde_json::Map::new();
        for (k, v) in pairs {
            map.insert((*k).to_string(), json!(v));
        }
        let expr = format!(
            "(()=>{{const m={};for(const [k,v] of Object.entries(m)) localStorage.setItem(k,v);return true;}})()",
            Value::Object(map)
        );
        let res = self
            .cdp
            .call(
                "Runtime.evaluate",
                json!({"expression": expr, "returnByValue": true}),
                Some(&self.session_id),
            )
            .await?;
        if res.get("exceptionDetails").is_some() {
            return Err("写入汽水签名会话存储失败".into());
        }
        Ok(())
    }

    pub async fn request(
        &self,
        method: &str,
        url: &str,
        headers: &[(String, String)],
        body: Option<&str>,
    ) -> Result<QishuiResponse, String> {
        let mut hmap = serde_json::Map::new();
        for (k, v) in headers {
            if k.eq_ignore_ascii_case("cookie")
                || k.eq_ignore_ascii_case("host")
                || k.eq_ignore_ascii_case("content-length")
            {
                continue;
            }
            hmap.insert(k.clone(), json!(v));
        }
        let request = json!({
            "method": method,
            "url": url,
            "headers": hmap,
            "body": body,
            "timeout": 180000,
        });
        let expr = format!(
            "(async()=>JSON.stringify(await window.__qishuiRequest({})))()",
            request
        );
        let res = self
            .cdp
            .call(
                "Runtime.evaluate",
                json!({"expression": expr, "awaitPromise": true, "returnByValue": true}),
                Some(&self.session_id),
            )
            .await?;
        if res.get("exceptionDetails").is_some() {
            return Err("汽水登录页面脚本执行失败".into());
        }
        let text = res
            .pointer("/result/value")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let value: Value =
            serde_json::from_str(text).map_err(|_| "汽水登录接口返回无效数据".to_string())?;
        let status = value.get("status").and_then(|v| v.as_u64()).unwrap_or(0) as u16;
        if !(200..400).contains(&status) {
            return Err(format!("汽水登录接口 HTTP {status}"));
        }
        let response_url = value
            .get("responseURL")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let cookies = self.cookies().await.unwrap_or_default();
        Ok(QishuiResponse {
            status,
            body: value
                .get("body")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            response_url,
            headers: value
                .get("headers")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            cookies,
        })
    }

    pub async fn cookies(&self) -> Result<Vec<(String, String)>, String> {
        let res = match self
            .cdp
            .call("Network.getAllCookies", json!({}), Some(&self.session_id))
            .await
        {
            Ok(v) => v,
            Err(_) => self.cdp.call("Storage.getCookies", json!({}), None).await?,
        };
        let mut out = Vec::new();
        if let Some(arr) = res.get("cookies").and_then(|v| v.as_array()) {
            for c in arr {
                if let (Some(n), Some(v)) = (
                    c.get("name").and_then(|x| x.as_str()),
                    c.get("value").and_then(|x| x.as_str()),
                ) {
                    out.push((n.to_string(), v.to_string()));
                }
            }
        }
        Ok(out)
    }

    pub fn close(&mut self) {
        let _ = self.child.start_kill();
        let _ = std::fs::remove_dir_all(&self.profile_dir);
    }
}

impl Drop for QishuiBrowser {
    fn drop(&mut self) {
        let _ = self.child.start_kill();
        let _ = std::fs::remove_dir_all(&self.profile_dir);
    }
}
