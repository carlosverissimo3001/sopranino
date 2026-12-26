'use client';

import { useRef, useCallback } from 'react';
import { Volume2, Volume1, VolumeX } from 'lucide-react';
import { DEFAULT_VOLUME } from '@/consts/consts';

interface VolumeSliderProps {
  volume: number;
  onVolumeChange: (v: number) => void;
}

export function VolumeSlider({ volume, onVolumeChange }: VolumeSliderProps) {
  const previousVolumeRef = useRef(volume || DEFAULT_VOLUME);

  const toggleMute = useCallback(() => {
    if (volume > 0) {
      previousVolumeRef.current = volume;
      onVolumeChange(0);
    } else {
      onVolumeChange(previousVolumeRef.current || DEFAULT_VOLUME);
    }
  }, [volume, onVolumeChange]);

  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    // Collapsed to the icon until you reach for it: volume is a preference,
    // not part of the round, and a permanently open slider took hero space.
    // group/focus-within so keyboard users get the same reveal as the mouse.
    // A phone gets the mute alone: it has its own buttons for how loud.
    <div className="group flex items-center gap-1.5 focus-within:gap-1.5">
      <button
        type="button"
        onClick={toggleMute}
        className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors after:absolute after:-inset-1 after:content-[''] hover:bg-fg/10 md:h-6 md:w-7 md:after:hidden"
        aria-label={volume === 0 ? 'Unmute' : 'Mute'}
      >
        <Icon className="w-4 h-4 text-fg/70" />
      </button>
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={volume}
        onChange={(e) => onVolumeChange(Number(e.target.value))}
        className="volume-slider m-0 hidden h-1 w-0 md:block opacity-0 appearance-none bg-fg/20 rounded-full outline-none cursor-pointer transition-[width,opacity] duration-200 group-hover:w-[90px] group-hover:opacity-100 group-focus-within:w-[90px] group-focus-within:opacity-100"
        aria-label="Volume"
        style={{
          background: `linear-gradient(to right, #1DB954 0%, #1DB954 ${volume * 100}%, rgb(var(--fg) / 0.18) ${volume * 100}%, rgb(var(--fg) / 0.18) 100%)`,
        }}
      />
      <style>{`
        .volume-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 12px;
          height: 12px;
          border-radius: 50%;
          background: rgb(var(--fg));
          cursor: pointer;
          border: none;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
        }
        .volume-slider::-moz-range-thumb {
          width: 12px;
          height: 12px;
          border-radius: 50%;
          background: rgb(var(--fg));
          cursor: pointer;
          border: none;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
        }
      `}</style>
    </div>
  );
}
