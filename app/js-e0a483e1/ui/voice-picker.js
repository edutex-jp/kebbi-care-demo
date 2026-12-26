import { h } from './dom.js';
import { kebbiImage } from './avatar.js';
import { loadSettings, saveSettings } from '../settings.js';
import { guideRate } from '../adapters/voice-profile.js';
import { say, stop, unlockAudio } from '../adapters/concierge.js';

export function voicePicker(sample = 'login_welcome', preview) {
  const select = h('select', {
    'aria-label': 'Kebbiの話す速さ',
    onchange: () => {
      const current = loadSettings();
      saveSettings({ ...current, kebbiRate: guideRate(Number(select.value)) });
      stop();
      if (current.voiceGuide) {
        unlockAudio();
        if (preview) void preview();
        else void say(sample);
      }
    },
  }, h('option', { value: '1' }, 'ふつう'), h('option', { value: '0.85' }, 'ゆっくり'));
  select.value = String(guideRate(loadSettings().kebbiRate));
  return h('label.kebbi-voice', {}, !preview && kebbiImage(),
    h('span', {}, h('b', {}, 'Kebbi'), h('small', {}, '話す速さ')), select);
}
