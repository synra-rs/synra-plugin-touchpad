//! The stateful headless boundary: the UI supplies contacts, never native mouse commands.
use crate::gestures::{Contact, Point, Recognizer};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    Connect {
        target: String,
    },
    Frame {
        #[serde(rename = "nowMs")]
        now_ms: u64,
        #[serde(rename = "sampleId")]
        sample_id: Option<u64>,
        contacts: Vec<Touch>,
    },
    Status,
    Cancel,
    Disconnect,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Touch {
    id: u32,
    x: f64,
    y: f64,
}

/// One plugin instance owns one controller and recognizer. Neither survives a new connection.
#[derive(Default)]
pub struct Touchpad {
    recognizer: Recognizer,
    session: Option<String>,
}

impl Touchpad {
    /// Run one declared action over the host's gated input channel.
    /// # Errors
    /// Refuses malformed frames, missing sessions and host failures without inventing success.
    pub fn invoke(
        &mut self,
        args: &str,
        mut channel: impl FnMut(Value) -> Result<Value, String>,
    ) -> Result<Value, String> {
        if args.len() > 4096 {
            self.disconnect(&mut channel);
            return Err("touch frame too large".to_owned());
        }
        let request: Request = match serde_json::from_str(args) {
            Ok(request) => request,
            Err(error) => {
                self.disconnect(&mut channel);
                return Err(error.to_string());
            }
        };
        match request {
            Request::Connect { target } => {
                self.disconnect(&mut channel);
                let state = channel(json!({"op":"open", "target":target}))?;
                let session = state
                    .get("session")
                    .and_then(Value::as_str)
                    .filter(|id| !id.is_empty())
                    .ok_or_else(|| "the host returned no input handle".to_owned())?;
                self.session = Some(session.to_owned());
                Ok(state)
            }
            Request::Status => self.status(&mut channel),
            Request::Disconnect => {
                self.disconnect(&mut channel);
                Ok(json!({"phase":"idle"}))
            }
            Request::Cancel => {
                let commands = self.recognizer.cancel().commands;
                if !commands.is_empty() {
                    return self.send(json!(commands), None, &mut channel);
                }
                self.status(&mut channel)
            }
            Request::Frame {
                now_ms,
                contacts,
                sample_id,
            } => {
                let contacts: Vec<_> = contacts
                    .into_iter()
                    .map(|touch| Contact {
                        id: touch.id,
                        position: Point {
                            x: touch.x,
                            y: touch.y,
                        },
                    })
                    .collect();
                let step = self.recognizer.update(now_ms, &contacts);
                let mut state = if step.commands.is_empty() {
                    self.status(&mut channel)?
                } else {
                    self.send(json!(step.commands), sample_id, &mut channel)?
                };
                if let Some(refusal) = step.refusal {
                    self.disconnect(&mut channel);
                    return Err(format!("touch gesture refused: {refusal:?}"));
                }
                if let Some(deadline) = self.recognizer.hold_deadline()
                    && let Some(fields) = state.as_object_mut()
                {
                    fields.insert("holdUntilMs".to_owned(), deadline.into());
                }
                Ok(state)
            }
        }
    }

    fn status(
        &self,
        channel: &mut impl FnMut(Value) -> Result<Value, String>,
    ) -> Result<Value, String> {
        match &self.session {
            Some(session) => channel(json!({"op":"status","session":session})),
            None => Ok(json!({"phase":"idle"})),
        }
    }

    fn send(
        &self,
        commands: Value,
        sample_id: Option<u64>,
        channel: &mut impl FnMut(Value) -> Result<Value, String>,
    ) -> Result<Value, String> {
        let session = self
            .session
            .as_ref()
            .ok_or_else(|| "no input session".to_owned())?;
        let mut frame = json!({"op":"frame","session":session,"commands":commands});
        if let Some(id) = sample_id {
            frame["sampleId"] = id.into();
        }
        channel(frame)
    }

    /// Stop without relying on a final up; the receiving host owns independent lease cleanup.
    pub fn disconnect(&mut self, channel: &mut impl FnMut(Value) -> Result<Value, String>) {
        if let Some(session) = self.session.take() {
            let _ = channel(json!({"op":"close","session":session}));
        }
        self.recognizer = Recognizer::default();
    }
}

#[cfg(test)]
mod tests;
