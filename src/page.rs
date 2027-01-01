//! A page remembers candidates, never authority. The second press opens the connection.
use crate::controller::{SURFACE, Touchpad};
use serde_json::Value;
use synra_plugin_sdk::{
    DeviceTarget,
    devices::{DevicePicker, Refresh, RosterError},
    peer_check::PeerCheck,
    views::{Interaction, ViewEffect, ViewError, ViewInput, ViewNode as Node, ViewTree},
};

pub(crate) struct Page {
    pub id: u64,
    pub controller: bool,
    pub pad: Option<Touchpad>,
    pub remembered: Option<String>,
    devices: DevicePicker,
    pub check: Option<PeerCheck>,
    request: u64,
    notice: Option<&'static str>,
}

impl Page {
    pub fn new(id: u64, controller: bool, remembered: Option<String>) -> Self {
        Self {
            id,
            controller,
            remembered,
            pad: None,
            devices: DevicePicker::default(),
            check: None,
            request: 0,
            notice: None,
        }
    }

    pub fn update(&mut self, devices: Result<Vec<DeviceTarget>, RosterError>) {
        let refresh = self.devices.refresh(devices);
        if refresh.retired() {
            self.check = None;
        }
        if refresh == Refresh::Lost {
            self.notice = Some("目标设备已离线或移除，请重新选择");
        }
    }

    fn target(&self) -> Option<&DeviceTarget> {
        self.devices.online()
    }

    pub fn interact(
        &mut self,
        event: Interaction,
        channel: impl FnMut(Value) -> Result<Value, String>,
    ) -> Result<ViewEffect, ViewError> {
        if event.id != self.id || event.request <= self.request || !self.controller {
            return Err(ViewError::Stale);
        }
        self.request = event.request;
        if !matches!(event.input, ViewInput::Press) {
            return Err(ViewError::Rejected);
        }
        if self.devices.error() == Some(RosterError::Unavailable)
            && (event.node, event.binding.as_str()) == (29, "retryDevices")
        {
            return Ok(ViewEffect::Refresh);
        }
        self.notice = None;
        if let Some(check) = &mut self.check {
            if (event.node, event.binding.as_str()) == (25, "back") {
                self.check = None;
                return Ok(ViewEffect::Refresh);
            }
            let peer = self.devices.online().ok_or(ViewError::Stale)?;
            return check.interact(&peer.id, event.node, &event.binding);
        }
        let picking = self.target().is_none() && self.pad.is_none();
        match (event.node, event.binding.as_str()) {
            (10..=15, "select") if picking => {
                self.devices
                    .select((event.node - 10) as usize)
                    .map_err(|_| ViewError::Stale)?;
            }
            (16, "prev") if picking => self.devices.turn(false)?,
            (17, "next") if picking => self.devices.turn(true)?,
            (20, "back") if self.pad.is_none() && !picking => self.devices.deselect(),
            (120, "checkSetup") if self.pad.is_none() => {
                let d = self.target().ok_or(ViewError::Stale)?;
                let (check, effect) = PeerCheck::begin(
                    &d.id,
                    "Touchpad",
                    &[("指针控制", "platform:control-pointer")],
                );
                self.check = Some(check);
                return Ok(effect);
            }
            (21, "connect") if self.pad.is_none() => {
                let d = self.target().ok_or(ViewError::Stale)?;
                #[cfg(target_arch = "wasm32")]
                if !synra_plugin_sdk::host::env_can("device:input")
                    || synra_plugin_sdk::devices::require_target(&d.id).is_err()
                {
                    self.notice = Some("无法请求控制，请确认目标在线并允许输入和发送消息");
                    return Ok(ViewEffect::Refresh);
                }
                match Touchpad::connect(d.id.clone(), label(d), channel) {
                    Ok(pad) => self.pad = Some(pad),
                    Err(_) => self.notice = Some("无法请求控制，请检查输入和设备发送权限"),
                }
            }
            (22, "stop") => {
                self.pad.take().ok_or(ViewError::Stale)?.disconnect(channel);
                self.devices.deselect();
            }
            _ => return Err(ViewError::Rejected),
        }
        Ok(ViewEffect::Refresh)
    }

    pub fn tree(&self, can_receive: bool) -> ViewTree {
        let mut nodes = Vec::new();
        if let Some(notice) = self.notice {
            nodes.push(Node::status(2, notice));
        }
        if !self.controller {
            nodes.push(Node::text(
                3,
                if can_receive {
                    "在发起端选择本设备并请求控制。按 Esc 可停止。"
                } else {
                    "本机尚未开放指针接收，请检查系统支持和插件的指针权限。"
                },
            ));
        } else if let Some(pad) = &self.pad {
            nodes.push(Node::status(3, format!("目标 · {}", pad.name)));
            nodes.push(Node::button(22, "停止并返回", "stop", true));
            nodes.push(Node::gesture_surface(SURFACE, pad.target.clone(), 2));
            nodes.push(Node::text(
                5,
                "单指移动或轻点，双指滚动或右击。双击后按住可拖拽。",
            ));
        } else if let Some(error) = self.devices.error() {
            nodes.push(Node::status(
                3,
                match error {
                    RosterError::Denied => "请先允许插件查看已配对的设备",
                    RosterError::Unavailable => "暂时无法读取设备，请刷新",
                },
            ));
            if error == RosterError::Unavailable {
                nodes.push(Node::button(29, "刷新设备", "retryDevices", true));
            }
        } else if let Some(d) = self.target() {
            if let Some(check) = &self.check {
                nodes.push(Node::status(3, format!("目标设备 · {}", label(d))));
                check.render(&mut nodes);
            } else {
                nodes.push(Node::text(3, format!("目标设备 · {}", label(d))));
                nodes.push(Node::button(21, "开始控制", "connect", true));
                nodes.push(Node::button(20, "更换设备", "back", true));
                nodes.push(PeerCheck::entry());
            }
        } else {
            self.picker(&mut nodes);
        }
        let root: Vec<_> = nodes.iter().map(|n| n.id).collect();
        nodes.push(Node::column(1, root));
        ViewTree { root: 1, nodes }
    }

    fn picker(&self, nodes: &mut Vec<Node>) {
        nodes.push(Node::text(
            3,
            if self.devices.is_empty() {
                "没有已配对的设备"
            } else {
                "选择目标设备"
            },
        ));
        for (i, d) in self.devices.visible().iter().enumerate() {
            let state = if !d.online {
                "离线"
            } else if self.remembered.as_ref() == Some(&d.id) {
                "上次使用"
            } else {
                "在线"
            };
            nodes.push(Node::button(
                10 + i as u32,
                format!("{} · {state}", label(d)),
                "select",
                d.online,
            ));
        }
        if self.devices.can_turn(false) {
            nodes.push(Node::button(16, "上一页", "prev", true));
        }
        if self.devices.can_turn(true) {
            nodes.push(Node::button(17, "下一页", "next", true));
        }
    }
}

fn label(device: &DeviceTarget) -> String {
    let name = synra_plugin_sdk::devices::label(&device.name, 16);
    format!(
        "{} · {}",
        name.trim(),
        device.id.get(28..).unwrap_or_default()
    )
}

#[cfg(test)]
mod tests;
