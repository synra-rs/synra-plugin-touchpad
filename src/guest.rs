//! Each component instance holds only its own foreground page.
use crate::page::Page;
use serde_json::Value;
use std::cell::RefCell;
use synra_plugin_sdk::{
    Error, Outcome, exports,
    gestures::{self, GestureBatch},
    host,
    views::{self, Interaction, ViewContext, ViewEffect, ViewError, ViewTree},
};

thread_local! {
    static PAGE: RefCell<Option<Page>> = const { RefCell::new(None) };
}

const LAST: &str = "last-computer";
struct Plugin;

fn channel(request: Value) -> Result<Value, String> {
    match host::input_session(&request.to_string()) {
        Outcome::Ok(json) => serde_json::from_str(&json).map_err(|error| error.to_string()),
        Outcome::Err(error) => Err(error.code),
    }
}

fn remembered() -> Option<String> {
    if host::env_can("storage:local:read")
        && let Outcome::Ok(raw) = host::storage_get(LAST)
    {
        return serde_json::from_str(&raw).ok();
    }
    None
}

fn render(page: &mut Page) -> ViewTree {
    if page.mobile && page.pad.is_none() {
        page.update(host::device_list().map_err(Into::into));
        if let Some(check) = &mut page.check {
            check.refresh(host::env_monotonic_ms());
        }
    }
    page.tree(!page.mobile && host::env_can("platform:control-pointer"))
}

impl views::Guest for Plugin {
    fn open(context: ViewContext) -> Result<ViewTree, ViewError> {
        PAGE.with_borrow_mut(|slot| {
            if context.entry != "touchpad" || slot.is_some() {
                return Err(ViewError::Unavailable);
            }
            let mobile = match host::env_host_kind().as_str() {
                "mobile" => true,
                "desktop" => false,
                _ => return Err(ViewError::Unavailable),
            };
            let page = slot.insert(Page::new(
                context.id,
                mobile,
                if mobile { remembered() } else { None },
            ));
            Ok(render(page))
        })
    }

    fn read(id: u64) -> Result<ViewTree, ViewError> {
        PAGE.with_borrow_mut(|slot| {
            slot.as_mut()
                .filter(|page| page.id == id)
                .map(render)
                .ok_or(ViewError::Stale)
        })
    }

    fn interact(event: Interaction) -> Result<ViewEffect, ViewError> {
        PAGE.with_borrow_mut(|slot| {
            slot.as_mut()
                .ok_or(ViewError::Stale)?
                .interact(event, channel)
        })
    }

    fn close(id: u64) {
        // Closing a view is pure. The host stops the connection independently.
        PAGE.with_borrow_mut(|slot| {
            if slot.as_ref().is_some_and(|page| page.id == id) {
                *slot = None;
            }
        });
    }
}

impl gestures::Guest for Plugin {
    fn sample(batch: GestureBatch) -> Result<Option<u64>, ViewError> {
        PAGE.with_borrow_mut(|slot| {
            let page = slot
                .as_mut()
                .filter(|p| p.id == batch.view_id)
                .ok_or(ViewError::Stale)?;
            let pad = page.pad.as_mut().ok_or(ViewError::Stale)?;
            let first = !pad.active_capture();
            let deadline = pad
                .consume(batch, channel)
                .map_err(|_| ViewError::Rejected)?;
            // Only an approved connection can receive samples. A candidate never opens a session.
            if first && page.remembered.as_ref() != Some(&pad.target) {
                page.remembered = Some(pad.target.clone());
                if host::env_can("storage:local:write")
                    && let Ok(value) = serde_json::to_string(&pad.target)
                {
                    let _ = host::storage_set(LAST, &value);
                }
            }
            Ok(deadline)
        })
    }
}

fn ok() -> Outcome {
    Outcome::Ok(String::new())
}

impl exports::synra::plugin::lifecycle::Guest for Plugin {
    fn activate(_: String) -> Outcome {
        ok()
    }
    fn deactivate() {
        PAGE.with_borrow_mut(|slot| {
            if let Some(mut pad) = slot.take().and_then(|page| page.pad) {
                pad.disconnect(channel);
            }
        });
    }
    fn migrate(_: String, _: String) -> Outcome {
        ok()
    }
    fn on_tick(_: String) -> Outcome {
        ok()
    }
    fn on_event(raw: String) -> Outcome {
        PAGE.with_borrow_mut(|slot| {
            let Some(check) = slot.as_mut().and_then(|page| page.check.as_mut()) else {
                return ok();
            };
            let Ok(event) = serde_json::from_str::<Value>(&raw) else {
                return Outcome::Err(Error {
                    code: "badArgument".into(),
                    message: "invalid lifecycle event".into(),
                    details: None,
                });
            };
            if event["event"] == "_synra.plugin.status.checked"
                && !check.receive(&event, host::env_monotonic_ms())
            {
                return Outcome::Err(Error {
                    code: "stale".into(),
                    message: "no matching Touchpad check".into(),
                    details: None,
                });
            }
            ok()
        })
    }
}

fn refused() -> Outcome {
    Outcome::Err(Error {
        code: "actionNotFound".to_owned(),
        message: "Touchpad requires a native foreground surface".to_owned(),
        details: None,
    })
}

impl exports::synra::plugin::share::Guest for Plugin {
    fn can_handle(_: String) -> String {
        r#"{"handled":false}"#.to_owned()
    }
    fn execute(_: String, _: String) -> Outcome {
        refused()
    }
}

impl exports::synra::plugin::actions::Guest for Plugin {
    fn invoke(_: String, _: String) -> Outcome {
        refused()
    }
}

synra_plugin_sdk::export!(Plugin, views, gestures);
