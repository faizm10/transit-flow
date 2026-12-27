"use client";

import { useState, useEffect, useRef } from "react";

const key = "transitflow.sound";
const phrases = {
  board: [440, 554],
  alert: [330, 247, 330],
  milestone: [392, 494, 587, 784],
};
export function useTransitSound() {
  const [enabled, setEnabled] = useState(false);
  const context = useRef<AudioContext | null>(null);
  useEffect(() => {
    try {
      setEnabled(localStorage.getItem(key) === "on");
    } catch {}
    return () => {
      // A milestone can coincide with leaving the running phase.
      const audio = context.current;
      context.current = null;
      if (audio) window.setTimeout(() => void audio.close(), 500);
    };
  }, []);
  function play(name: keyof typeof phrases, override = false) {
    if (!(override || enabled) || !window.AudioContext) return;
    const ac = (context.current ??= new AudioContext());
    if (ac.state === "suspended") void ac.resume();
    phrases[name].forEach((freq, i) => {
      const voice = ac.createOscillator(),
        volume = ac.createGain();
      const start = ac.currentTime + 0.09 * i;
      voice.frequency.value = freq;
      voice.type = name === "alert" ? "triangle" : "sine";
      volume.gain.setValueAtTime(0.0001, start);
      volume.gain.exponentialRampToValueAtTime(0.04, start + 0.012);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.17);
      voice.connect(volume).connect(ac.destination);
      voice.start(start);
      voice.stop(start + 0.2);
    });
  }
  function toggle() {
    try {
      localStorage.setItem(key, enabled ? "off" : "on");
    } catch {}
    if (!enabled) play("board", true);
    setEnabled(!enabled);
  }
  return { enabled, toggle, play };
}
