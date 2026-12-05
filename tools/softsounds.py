# Synthesizes soft, warm chess sounds: wooden taps for moves, marimba/bell tones for events.
import numpy as np, wave, subprocess, sys, os

SR = 44100
out = sys.argv[1]
rng = np.random.default_rng(7)

def t_(dur): return np.arange(int(SR * dur)) / SR

def lowpass(x, fc):
    # simple one-pole, run twice for a gentler 12 dB/oct slope
    a = np.exp(-2 * np.pi * fc / SR)
    for _ in range(2):
        y = np.zeros_like(x); prev = 0.0
        for i, v in enumerate(x):
            prev = (1 - a) * v + a * prev; y[i] = prev
        x = y
    return x

def tap(dur=0.16, pitch=1.0, weight=1.0, bright=1800):
    """A felt-bottomed wooden piece set down on a wooden board."""
    t = t_(dur)
    env_click = np.exp(-t / 0.0045)
    click = lowpass(rng.standard_normal(len(t)) * env_click, bright) * 0.9
    body = (np.sin(2 * np.pi * 190 * pitch * t) * 0.9 * np.exp(-t / 0.030)
            + np.sin(2 * np.pi * 410 * pitch * t) * 0.55 * np.exp(-t / 0.018)
            + np.sin(2 * np.pi * 860 * pitch * t) * 0.25 * np.exp(-t / 0.010))
    att = np.minimum(1, t / 0.0015)
    return (click * 1.4 + body * weight) * att

def mallet(freq, dur=0.9, amp=1.0, decay=0.28):
    """Soft marimba-like note: fundamental + quickly fading 4th harmonic."""
    t = t_(dur)
    att = np.minimum(1, t / 0.006)
    x = (np.sin(2 * np.pi * freq * t) * np.exp(-t / decay)
         + 0.25 * np.sin(2 * np.pi * freq * 3.98 * t) * np.exp(-t / (decay * 0.18))
         + 0.08 * np.sin(2 * np.pi * freq * 9.9 * t) * np.exp(-t / 0.02))
    return x * att * amp

def bell(freq, dur=1.2, amp=1.0):
    t = t_(dur)
    att = np.minimum(1, t / 0.004)
    x = (np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.45)
         + 0.3 * np.sin(2 * np.pi * freq * 2.0 * t) * np.exp(-t / 0.25)
         + 0.12 * np.sin(2 * np.pi * freq * 3.01 * t) * np.exp(-t / 0.12))
    return x * att * amp

def mix(parts, dur):
    y = np.zeros(int(SR * dur))
    for at, x in parts:
        i = int(at * SR); n = min(len(x), len(y) - i)
        y[i:i + n] += x[:n]
    return y

def save(name, y, peak=0.5):
    y = y / (np.max(np.abs(y)) + 1e-9) * peak
    fade = int(SR * 0.01); y[-fade:] *= np.linspace(1, 0, fade)
    wav = os.path.join(out, name + '.wav')
    with wave.open(wav, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((y * 32767).astype(np.int16).tobytes())
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-codec:a', 'libmp3lame', '-b:a', '96k', os.path.join(out, name + '.mp3')], check=True)
    os.remove(wav)

C5, E5, G5, A4, C6, D5, F5 = 523.25, 659.25, 783.99, 440.0, 1046.5, 587.33, 698.46

save('move', tap(), 0.55)
save('capture', mix([(0, tap(pitch=0.92, weight=1.1, bright=2400)), (0.028, tap(pitch=1.15, weight=0.6, bright=2000) * 0.8)], 0.22), 0.6)
save('castle', mix([(0, tap()), (0.12, tap(pitch=1.08) * 0.9)], 0.3), 0.55)
save('check', mix([(0, tap()), (0.03, mallet(G5, 0.6, 0.55, 0.18))], 0.6), 0.5)
save('promote', mix([(0, tap()), (0.05, mallet(E5, 0.6, 0.5, 0.18)), (0.16, mallet(C6, 0.8, 0.5, 0.25))], 0.9), 0.5)
save('start', mix([(0, mallet(C5, 0.9, 0.8)), (0.13, mallet(G5, 1.0, 0.8))], 1.2), 0.45)
save('win', mix([(0, mallet(C5, 1.0, 0.8)), (0.12, mallet(E5, 1.0, 0.8)), (0.24, mallet(G5, 1.0, 0.8)), (0.38, mallet(C6, 1.3, 0.9, 0.4))], 1.8), 0.45)
save('end', mix([(0, mallet(G5, 1.0, 0.8)), (0.16, mallet(C5, 1.3, 0.85, 0.38))], 1.5), 0.45)
save('lowtime', mix([(0, mallet(A4 * 2, 0.3, 0.6, 0.06)), (0.18, mallet(A4 * 2, 0.3, 0.6, 0.06))], 0.5), 0.4)
save('notify', mix([(0, bell(E5 * 2, 0.9, 0.7)), (0.11, bell(G5 * 2, 1.1, 0.7))], 1.3), 0.35)
save('chat', bell(C6, 0.45, 1.0) * np.exp(-t_(0.45) / 0.09), 0.3)
save('illegal', mix([(0, tap(pitch=0.7, weight=1.2, bright=900)), (0.07, tap(pitch=0.65, weight=1.0, bright=800) * 0.6)], 0.22), 0.4)
print('done')
