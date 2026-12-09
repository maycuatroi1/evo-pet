use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use serde::Serialize;
use tauri::http::{header, Request, Response, StatusCode};
use tauri::webview::{NewWindowResponse, WebviewBuilder};
use tauri::window::WindowBuilder;
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, Runtime, UriSchemeContext, Url, Webview,
    WebviewUrl, Window, WindowEvent,
};

pub const SCHEME: &str = "evo-visual";
pub const VISUAL_CSP: &str = "default-src 'none'; script-src 'unsafe-inline'; \
style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; \
connect-src 'none'; frame-src 'none'; child-src 'none'; worker-src 'none'; object-src 'none'; \
form-action 'none'; base-uri 'none'";
pub const WINDOW_PREFIX: &str = "visual-";
pub const BAR_PREFIX: &str = "visualbar-";
pub const DOC_PREFIX: &str = "visualdoc-";
const BAR_HEIGHT: f64 = 62.0;
const DOC_INSET: f64 = 14.0;
const PAPER: tauri::window::Color = tauri::window::Color(0xFF, 0xFB, 0xF0, 0xFF);
const MAX_HTML_BYTES: usize = 2 * 1024 * 1024;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrameInfo {
    pub key: String,
    pub title: String,
    pub link: Option<String>,
    pub pinned: bool,
    pub format: &'static str,
}

pub fn format_of(body: Option<&str>, content: Option<&str>) -> &'static str {
    let is_svg = |t: &str| {
        let t = t.trim_start();
        let t = t.strip_prefix("<?xml").map_or(t, |r| {
            r.split_once("?>").map_or(r, |(_, rest)| rest).trim_start()
        });
        t.get(..4).is_some_and(|p| p.eq_ignore_ascii_case("<svg"))
    };
    let live = content.filter(|c| !is_svg(c));
    if live.is_none() && (body.is_some_and(is_svg) || content.is_some_and(is_svg)) {
        return "SVG";
    }
    let canvas = |t: &str| t.to_ascii_lowercase().contains("<canvas");
    if live.or(body).is_some_and(canvas) {
        "CANVAS"
    } else {
        "HTML"
    }
}

struct Frame {
    info: FrameInfo,
    html: String,
}

#[derive(Default)]
pub struct Frames {
    next: AtomicU32,
    open: Mutex<HashMap<u32, Frame>>,
}

impl Frames {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<u32, Frame>> {
        self.open.lock().expect("visual frames lock")
    }

    fn html(&self, id: u32) -> Option<String> {
        self.lock().get(&id).map(|f| f.html.clone())
    }

    pub fn info(&self, id: u32) -> Option<FrameInfo> {
        self.lock().get(&id).map(|f| f.info.clone())
    }

    pub fn page(&self, id: u32) -> Option<(FrameInfo, String)> {
        self.lock()
            .get(&id)
            .map(|f| (f.info.clone(), f.html.clone()))
    }

    pub fn set_pinned(&self, id: u32, pinned: bool) {
        if let Some(frame) = self.lock().get_mut(&id) {
            frame.info.pinned = pinned;
        }
    }

    fn remove(&self, id: u32) {
        self.lock().remove(&id);
    }
}

pub fn frame_id(label: &str, prefix: &str) -> Option<u32> {
    label.strip_prefix(prefix)?.parse().ok()
}

pub fn document_url(id: u32) -> Url {
    let raw = if cfg!(windows) {
        format!("http://{SCHEME}.localhost/{id}")
    } else {
        format!("{SCHEME}://localhost/{id}")
    };
    Url::parse(&raw).expect("visual document URL")
}

pub fn is_document_url(url: &Url, id: u32) -> bool {
    let own = document_url(id);
    url.scheme() == own.scheme() && url.host_str() == own.host_str() && url.path() == own.path()
}

pub fn respond<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
) -> Response<Vec<u8>> {
    let id = request.uri().path().trim_matches('/').parse::<u32>().ok();
    let html = id.and_then(|id| ctx.app_handle().state::<Frames>().html(id));
    let builder = Response::builder()
        .header(header::CONTENT_SECURITY_POLICY, VISUAL_CSP)
        .header(header::X_CONTENT_TYPE_OPTIONS, "nosniff")
        .header(header::REFERRER_POLICY, "no-referrer")
        .header(header::CACHE_CONTROL, "no-store");
    let response = match html {
        Some(html) => builder
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
            .body(html.into_bytes()),
        None => builder
            .status(StatusCode::NOT_FOUND)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .body(b"This visual is closed.".to_vec()),
    };
    response.expect("visual response")
}

fn doc_frame(window: LogicalSize<f64>) -> (LogicalPosition<f64>, LogicalSize<f64>) {
    (
        LogicalPosition::new(DOC_INSET, BAR_HEIGHT + DOC_INSET),
        LogicalSize::new(
            (window.width - 2.0 * DOC_INSET).max(0.0),
            (window.height - BAR_HEIGHT - 2.0 * DOC_INSET).max(0.0),
        ),
    )
}

fn layout<R: Runtime>(window: &Window<R>, id: u32) -> tauri::Result<()> {
    let scale = window.scale_factor()?;
    let size = window.inner_size()?.to_logical::<f64>(scale);
    let app = window.app_handle();
    if let Some(bar) = app.get_webview(&format!("{BAR_PREFIX}{id}")) {
        bar.set_position(LogicalPosition::new(0.0, 0.0))?;
        bar.set_size(LogicalSize::new(size.width, BAR_HEIGHT))?;
    }
    if let Some(doc) = app.get_webview(&format!("{DOC_PREFIX}{id}")) {
        let (position, doc_size) = doc_frame(size);
        doc.set_position(position)?;
        doc.set_size(doc_size)?;
    }
    Ok(())
}

pub fn open<R: Runtime>(
    app: &AppHandle<R>,
    key: String,
    title: String,
    link: Option<String>,
    format: &'static str,
    html: String,
) -> anyhow::Result<()> {
    anyhow::ensure!(html.len() <= MAX_HTML_BYTES, "a visual holds at most 2 MB");
    let frames = app.state::<Frames>();
    let id = frames.next.fetch_add(1, Ordering::Relaxed) + 1;
    frames.lock().insert(
        id,
        Frame {
            info: FrameInfo {
                key,
                title: title.clone(),
                link,
                pinned: false,
                format,
            },
            html,
        },
    );
    let opened = build(app, id, &title);
    if opened.is_err() {
        frames.remove(id);
    }
    opened
}

fn build<R: Runtime>(app: &AppHandle<R>, id: u32, title: &str) -> anyhow::Result<()> {
    let window = WindowBuilder::new(app, format!("{WINDOW_PREFIX}{id}"))
        .title(title)
        .inner_size(960.0, 720.0)
        .min_inner_size(360.0, 240.0)
        .background_color(PAPER)
        .build()?;
    let scale = window.scale_factor()?;
    let size = window.inner_size()?.to_logical::<f64>(scale);
    let bar = WebviewBuilder::new(
        format!("{BAR_PREFIX}{id}"),
        WebviewUrl::App("index.html".into()),
    );
    window.add_child(
        bar,
        LogicalPosition::new(0.0, 0.0),
        LogicalSize::new(size.width, BAR_HEIGHT),
    )?;
    let doc = WebviewBuilder::new(
        format!("{DOC_PREFIX}{id}"),
        WebviewUrl::CustomProtocol(document_url(id)),
    )
    .incognito(true)
    .disable_drag_drop_handler()
    .on_navigation(move |url| is_document_url(url, id))
    .on_new_window(|_, _| NewWindowResponse::Deny);
    let (position, doc_size) = doc_frame(size);
    window.add_child(doc, position, doc_size)?;
    let handle = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. } => {
            if let Err(e) = layout(&handle, id) {
                log::warn!("could not lay out visual {id}: {e}");
            }
        }
        WindowEvent::Destroyed => handle.app_handle().state::<Frames>().remove(id),
        _ => {}
    });
    window.set_focus()?;
    Ok(())
}

pub fn bar_frame<R: Runtime>(webview: &Webview<R>) -> Result<u32, String> {
    frame_id(webview.label(), BAR_PREFIX).ok_or_else(|| "not a visual toolbar".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_carry_the_frame_id() {
        assert_eq!(frame_id("visualbar-7", BAR_PREFIX), Some(7));
        assert_eq!(frame_id("visualdoc-7", BAR_PREFIX), None);
        assert_eq!(frame_id("panel", BAR_PREFIX), None);
    }

    #[test]
    fn the_toolbar_names_the_format() {
        assert_eq!(format_of(Some("<svg viewBox='0 0 1 1'/>"), None), "SVG");
        assert_eq!(
            format_of(None, Some("<?xml version='1.0'?>\n<svg/>")),
            "SVG"
        );
        assert_eq!(
            format_of(Some("chart"), Some("<CANVAS id=c></canvas>")),
            "CANVAS"
        );
        assert_eq!(format_of(None, Some("<h1>Report</h1>")), "HTML");
        assert_eq!(
            format_of(Some("<svg/>"), Some("<canvas></canvas>")),
            "CANVAS"
        );
    }

    #[test]
    fn the_document_sits_inset_below_the_toolbar() {
        let (at, size) = doc_frame(LogicalSize::new(960.0, 720.0));
        assert_eq!((at.x, at.y), (DOC_INSET, BAR_HEIGHT + DOC_INSET));
        assert_eq!(
            (size.width, size.height),
            (960.0 - 28.0, 720.0 - BAR_HEIGHT - 28.0)
        );
    }

    #[test]
    fn a_document_navigates_only_to_itself() {
        let own = document_url(3);
        assert!(is_document_url(&own, 3));
        assert!(!is_document_url(&document_url(4), 3));
        assert!(!is_document_url(
            &Url::parse("https://example.com/3").unwrap(),
            3
        ));
        assert!(!is_document_url(
            &Url::parse("tauri://localhost/").unwrap(),
            3
        ));
    }

    #[test]
    fn the_policy_denies_everything_but_inline_code() {
        assert!(VISUAL_CSP.starts_with("default-src 'none'"));
        for directive in [
            "connect-src 'none'",
            "frame-src 'none'",
            "form-action 'none'",
        ] {
            assert!(VISUAL_CSP.contains(directive), "{directive}");
        }
        assert!(!VISUAL_CSP.contains("http"));
        assert!(!VISUAL_CSP.contains("'self'"));
    }
}
