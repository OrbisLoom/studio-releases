import { AUDIO_SERVICE, definePlugin, type Plugin } from '@orbisloom/vertecs';
import { ANCIENT_REALMS_STATE, ancientRealmsEvents } from '../domain';

/**
 * Procedural Pentatonic & Elemental Audio Bridge (G7 Compliant — Zero raw AudioContext).
 * Uses `@orbisloom/vertecs` `AUDIO_SERVICE.playSynth(...)` exclusively.
 */
export function createAncientRealmsAudioPlugin(): Plugin {
    return definePlugin({
        id: 'ancient-realms.audio',
        requires: ['ancient-realms.domain'],
        setup(ctx) {
            const state = ctx.require(ANCIENT_REALMS_STATE);
            const getAudio = () => ctx.get(AUDIO_SERVICE);

            ctx.effect(ancientRealmsEvents.muteChanged, ({ muted }) => {
                const a = getAudio();
                if (!a) return;
                if ('setMute' in a && typeof a.setMute === 'function') {
                    a.setMute('master', muted);
                } else {
                    a.channels?.setMute('master', muted);
                }
            });

            ctx.effect(ancientRealmsEvents.sfx, ({ kind }) => {
                const a = getAudio();
                if (!a || state.muted) return;

                if (kind === 'rain') {
                    a.playSynth({
                        kind: 'noise',
                        channel: 'sfx',
                        frequency: 2400,
                        q: 0.9,
                        durationSec: 0.08,
                        volume: 0.08,
                        noiseColor: 'white',
                    });
                } else if (kind === 'sculpt') {
                    a.playSynth({
                        kind: 'tone',
                        channel: 'sfx',
                        waveform: 'triangle',
                        freqStart: 165,
                        freqEnd: 98,
                        durationSec: 0.07,
                        volume: 0.14,
                    });
                } else if (kind === 'bolt') {
                    a.playSynth({
                        kind: 'noise',
                        channel: 'sfx',
                        frequency: 420,
                        q: 0.65,
                        durationSec: 0.36,
                        volume: 0.38,
                        noiseColor: 'white',
                    });
                    a.playSynth({
                        kind: 'tone',
                        channel: 'sfx',
                        waveform: 'sawtooth',
                        freqStart: 180,
                        freqEnd: 46,
                        durationSec: 0.32,
                        volume: 0.22,
                    });
                } else if (kind === 'wind') {
                    a.playSynth({
                        kind: 'noise',
                        channel: 'sfx',
                        frequency: 620,
                        q: 1.4,
                        durationSec: 0.42,
                        volume: 0.16,
                        noiseColor: 'white',
                    });
                } else if (kind === 'bloom') {
                    const notes = [523.25, 659.25, 783.99];
                    notes.forEach((f, idx) => {
                        a.playSynth({
                            kind: 'tone',
                            channel: 'sfx',
                            waveform: 'sine',
                            freqStart: f,
                            freqEnd: f * 1.02,
                            durationSec: 0.18,
                            delaySec: idx * 0.06,
                            volume: 0.14,
                        });
                    });
                } else if (kind === 'splash') {
                    a.playSynth({
                        kind: 'noise',
                        channel: 'sfx',
                        frequency: 1150,
                        q: 0.85,
                        durationSec: 0.14,
                        volume: 0.18,
                        noiseColor: 'white',
                    });
                } else if (kind === 'chime') {
                    // Warm pentatonic bronze bell arpeggio
                    const notes = [392.0, 440.0, 523.25, 659.25];
                    notes.forEach((f, idx) => {
                        a.playSynth({
                            kind: 'tone',
                            channel: 'sfx',
                            waveform: 'triangle',
                            freqStart: f,
                            freqEnd: f * 0.995,
                            durationSec: 0.28,
                            delaySec: idx * 0.075,
                            volume: 0.16,
                        });
                    });
                }
            });
        },
    });
}
