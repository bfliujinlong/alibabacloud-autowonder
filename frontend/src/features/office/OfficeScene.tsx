import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { VisualState } from './scene/visual';

type Renderer = typeof import('./scene/scene');
// 交互接口升级后，让访问过旧版的浏览器重新请求场景模块。
const rendererUrl = '/office/renderer-v1.js?v=2';
function loadRenderer(): Promise<Renderer> {
  return import.meta.env.DEV ? import('./scene/scene') : import(/* @vite-ignore */ rendererUrl);
}

export type OfficeTheme = 'light' | 'dark';

export function OfficeScene({ visual, theme = 'light', onMember, onDecisions, onTick }: {
  visual: VisualState;
  theme?: OfficeTheme;
  onMember: (id: number) => void;
  onDecisions?: () => void;
  onTick?: () => void;
}) {
  const { t, i18n } = useTranslation('office');
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const tick = useRef(onTick);
  const select = useRef(onMember);
  const openDecisions = useRef(onDecisions);
  tick.current = onTick;
  select.current = onMember;
  openDecisions.current = onDecisions;
  const [engine, setEngine] = useState<Renderer>();
  const [failed, setFailed] = useState(false);
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const sceneRef = useRef<ReturnType<Renderer['createOffice']> | null>(null);
  useEffect(() => {
    let active = true;
    loadRenderer().then(renderer => { if (active) setEngine(renderer); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    const container = host.current;
    if (!engine || !container || !labels.current) return;
    let frame = 0;
    let previous: number | undefined;
    let lastUpdate = 0;
    setFailed(false);
    let created: ReturnType<Renderer['createOffice']> | undefined;
    try {
      created = engine.createOffice(container, labels.current, visual, id => select.current(id), t,
        { open: () => openDecisions.current?.(), available: () => !!openDecisions.current },
        { theme: themeRef.current });
      created.render(visual.time);
    } catch {
      created?.dispose();
      setFailed(true);
      return;
    }
    const scene = created;
    sceneRef.current = scene;
    const canvas = container.querySelector('canvas');
    function onContextLost(event: Event) {
      event.preventDefault();
      cancelAnimationFrame(frame);
      setFailed(true);
    }
    function onContextRestored() {
      setFailed(false);
      previous = undefined;
      frame = requestAnimationFrame(animate);
    }
    function animate(now: number) {
      const elapsed = previous === undefined ? 0 : (now - previous) / 1000;
      if (previous !== undefined && elapsed < 1 / 33) {
        frame = requestAnimationFrame(animate);
        return;
      }
      previous = now;
      visual.advance(Math.min(elapsed, 0.18));
      scene.render(visual.time);
      if (now - lastUpdate >= 400) {
        tick.current?.();
        lastUpdate = now;
      }
      frame = requestAnimationFrame(animate);
    }
    canvas?.addEventListener('webglcontextlost', onContextLost);
    canvas?.addEventListener('webglcontextrestored', onContextRestored);
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      canvas?.removeEventListener('webglcontextlost', onContextLost);
      canvas?.removeEventListener('webglcontextrestored', onContextRestored);
      if (sceneRef.current === scene) sceneRef.current = null;
      scene.dispose();
    };
  }, [engine, visual, i18n.language, t]);
  // 开灯/关灯只改灯光与环境参数，不重建 WebGL 场景。
  useEffect(() => { sceneRef.current?.setTheme(theme); }, [theme]);
  return (
    <div className="awo-viewport">
      <div className="awo-canvas" ref={host} />
      <div className="awo-labels" ref={labels} />
      {failed && <div className="awo-scene-fallback" role="status">{t('webglError')}</div>}
    </div>
  );
}
