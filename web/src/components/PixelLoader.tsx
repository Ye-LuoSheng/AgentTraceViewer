import React from 'react';

interface PixelLoaderProps {
  size?: number;
  className?: string;
}

// Diagonal wave delay indices matching a 3x3 pixel wavefront
const WAVE_DELAYS_MS = [0, 95, 190, 95, 190, 285, 190, 285, 380];

export const PixelLoader: React.FC<PixelLoaderProps> = ({ size = 12, className }) => {
  return (
    <span
      className={className ? `pixel-loader ${className}` : 'pixel-loader'}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {WAVE_DELAYS_MS.map((delay, idx) => (
        <span
          key={idx}
          className="pixel-cell"
          style={{ animationDelay: `${delay}ms` }}
        />
      ))}
    </span>
  );
};
