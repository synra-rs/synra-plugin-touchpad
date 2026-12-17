<script setup lang="ts">
import type { TouchpadHost } from './host'
import { UiButton, UiDevicePicker, UiFeedback, UiPage, UiPeerSetup, UiSection } from '@synra/theme/vue'
import { computed, onMounted, ref, watch } from 'vue'
import { windowHost } from './host'
import { useSession } from './session'
import { useSurface } from './surface'
import { useComputers } from './targets'
import TimingPanel from './TimingPanel.vue'

const props = defineProps<{ host?: TouchpadHost }>()
const host = props.host ?? windowHost()
const desktop = host?.env.hostKind() === 'desktop'
const receiverAllowed = host?.env.can('platform:control-pointer') ?? false
const receiverSupported = host?.env.platform() === 'windows'
const { devices, selected, selectedId, pending: targetsPending, error: targetsError, refresh, remember } = useComputers(host)
const { state, error: sessionError, pending, connect, disconnect, frame, cancelGesture, timing } = useSession(host)
const setupBlocked = ref(false)
const active = computed(() => state.value.phase === 'active')
const waiting = computed(() => state.value.phase === 'pending')
const connectedOrPending = computed(() => active.value || waiting.value || pending.value)
const surface = useSurface(() => active.value, frame, cancelGesture)
watch(() => state.value.holdUntilMs, surface.armHold)
const stateLabel = computed(() => active.value ? '已连接' : waiting.value ? '等待电脑允许' : pending.value ? '正在发起连接' : '未连接')
const unavailable = computed(() => {
  if (targetsPending.value)
    return ''
  if (!devices.value.length)
    return '请在 Synra 的设备页配对 Windows 电脑。'
  if (selected.value && !selected.value.online)
    return `${selected.value.displayName} 已离线，请在电脑上打开 Synra 或选择其他电脑。`
  if (!devices.value.some(computer => computer.online))
    return '已配对的电脑都离线。请在电脑上打开 Synra，确认设备在同一网络，再刷新。'
  return ''
})

function toggleConnection() {
  if (connectedOrPending.value)
    disconnect()
  else if (selected.value?.online)
    void connect(selected.value.deviceId)
}

watch(selectedId, () => {
  surface.clear()
  if (connectedOrPending.value)
    disconnect()
})
watch(active, (value) => {
  if (value)
    remember(selectedId.value)
  else
    surface.clear()
})
onMounted(() => {
  if (host)
    document.documentElement.dataset.theme = host.env.darkMode() ? 'dark' : 'light'
  if (!desktop)
    void refresh()
})
</script>

<template>
  <UiPage title="触摸板" class="touchpad-page">
    <UiSection v-if="desktop" :title="receiverSupported ? '电脑接收端' : '此电脑暂不支持接收控制'">
      <p v-if="receiverSupported" class="receiver-copy">
        在手机上打开触摸板并选择这台电脑。收到请求后，在 Synra 中允许本次控制。
      </p>
      <p v-else class="receiver-copy">
        请在手机上选择一台 Windows 电脑。
      </p>
      <UiFeedback v-if="receiverSupported && !receiverAllowed" tone="warning">
        请先在此插件的权限中允许鼠标控制。
      </UiFeedback>
      <p v-if="receiverSupported" class="receiver-copy">
        你可以在 Synra 中随时停止控制。断开时会自动松开鼠标按键。
      </p>
    </UiSection>

    <template v-else>
      <UiSection class="touchpad-connection">
        <UiDevicePicker id="computer" v-model="selectedId" :devices="devices" :busy="targetsPending" :disabled="!host || connectedOrPending" @refresh="refresh" />
        <UiPeerSetup
          v-if="host && !connectedOrPending"
          :target="selected"
          :probe="host.device.pluginStatus"
          :open-sync="host.device.openPluginSync"
          plugin="触摸板"
          capability="platform:control-pointer"
          permission="控制鼠标"
          @blocked="setupBlocked = $event"
        />
        <div class="connection-row">
          <div class="connection-state" role="status">
            <p class="connection-label" :class="{ connected: active }">
              {{ stateLabel }}
            </p>
            <p v-if="waiting" class="connection-hint">
              请在 {{ selected?.displayName }} 允许本次控制。
            </p>
            <p v-else-if="active" class="connection-hint">
              正在控制 {{ selected?.displayName }}
            </p>
          </div>
          <UiButton
            :variant="connectedOrPending ? 'default' : 'primary'"
            :disabled="!connectedOrPending && (!host || !selected?.online || targetsPending || setupBlocked)"
            @click="toggleConnection"
          >
            {{ active ? '断开' : connectedOrPending ? '取消' : '连接' }}
          </UiButton>
        </div>
        <UiFeedback v-if="!host" tone="warning">
          请在 Synra 中打开此插件。
        </UiFeedback>
        <UiFeedback v-else-if="targetsError || sessionError" tone="error" announce="assertive">
          {{ targetsError || sessionError }}
        </UiFeedback>
        <UiFeedback v-else-if="unavailable" announce="polite">
          {{ unavailable }}
        </UiFeedback>
      </UiSection>

      <section
        class="touchpad"
        :class="{ ready: active, touching: surface.count.value > 0 }"
        aria-label="触摸板区域"
        :aria-disabled="!active"
        @pointerdown="surface.start"
        @pointermove="surface.move"
        @pointerup="surface.end"
        @pointercancel="surface.cancelled"
        @lostpointercapture="surface.cancelled"
      >
        <span class="touchpad-mark" aria-hidden="true"><span v-for="mark in 4" :key="mark" /></span>
        <p>{{ active ? '在此滑动或轻点' : '连接后即可使用触摸板' }}</p>
      </section>

      <details class="touchpad-guide">
        <summary>触摸板手势</summary>
        <ul id="gestures" class="gestures">
          <li><strong>单指滑动</strong>移动指针</li>
          <li><strong>单指轻点</strong>鼠标左键</li>
          <li><strong>双指滑动</strong>滚动页面</li>
          <li><strong>双指轻点</strong>鼠标右键</li>
          <li><strong>双击后按住</strong>拖拽，抬手松开</li>
        </ul>
      </details>
      <TimingPanel :timing="timing" :active="active" />
    </template>
  </UiPage>
</template>
