import type React from 'react';
import { useCallback, useRef, useState } from 'react';

interface GlideState {
  top: number;
  height: number;
  visible: boolean;
}

export function useGlideIndicator<T extends HTMLElement = HTMLDivElement>() {
  const listRef = useRef<T | null>(null);
  const [glide, setGlide] = useState<GlideState>({ top: 0, height: 0, visible: false });

  const onItemEnter = useCallback((el: HTMLElement) => {
    setGlide({
      top: el.offsetTop,
      height: el.offsetHeight,
      visible: true,
    });
  }, []);

  const onListLeave = useCallback(() => {
    setGlide((cur) => (cur.visible ? { ...cur, visible: false } : cur));
  }, []);

  const glideStyle: React.CSSProperties = {
    transform: `translateY(${glide.top}px)`,
    height: glide.height,
    opacity: glide.visible ? 1 : 0,
  };

  return {
    listRef,
    glideStyle,
    onItemEnter,
    onListLeave,
  };
}
