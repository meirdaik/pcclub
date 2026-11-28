import React, { useEffect, useRef } from 'react';

export default function CyberParallaxBg() {
  const auroraRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const particlesRef = useRef<HTMLDivElement>(null);
  const spotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let sx = window.innerWidth / 2;
    let sy = window.innerHeight / 2;
    let tsx = sx;
    let tsy = sy;
    let raf = 0;

    const onMove = (e: MouseEvent) => {
      tx = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      ty = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      tsx = e.clientX;
      tsy = e.clientY;
    };

    const tick = () => {
      cx += (tx - cx) * 0.06;
      cy += (ty - cy) * 0.06;
      sx += (tsx - sx) * 0.1;
      sy += (tsy - sy) * 0.1;

      if (auroraRef.current) {
        auroraRef.current.style.transform = `translate3d(${cx * -12}px, ${cy * -12}px, 0)`;
      }
      if (gridRef.current) {
        gridRef.current.style.transform = `translate3d(${cx * -24}px, ${cy * -24}px, 0)`;
      }
      if (particlesRef.current) {
        particlesRef.current.style.transform = `translate3d(${cx * -42}px, ${cy * -42}px, 0)`;
      }
      if (spotRef.current) {
        spotRef.current.style.transform = `translate3d(${sx - 260}px, ${sy - 260}px, 0)`;
      }
      raf = requestAnimationFrame(tick);
    };

    window.addEventListener('mousemove', onMove, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => {
      window.removeEventListener('mousemove', onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div style={styles.root} aria-hidden="true">
      <div ref={auroraRef} style={styles.layer}>
        <div style={styles.orbCyan} />
        <div style={styles.orbPurple} />
      </div>
      <div ref={spotRef} style={styles.spotlight} />
      <div ref={gridRef} style={styles.gridLayer} />
      <div ref={particlesRef} style={styles.layer}>
        {Array.from({ length: 18 }).map((_, i) => (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: `${(i * 5.6 + 3) % 95}%`,
              top: `${(i * 8.9 + 4) % 92}%`,
              width: `${(i % 2) + 2}px`,
              height: `${(i % 2) + 2}px`,
              borderRadius: '50%',
              backgroundColor: i % 2 === 0 ? '#00f0ff' : '#9d4edd',
              boxShadow: `0 0 8px ${i % 2 === 0 ? '#00f0ff' : '#9d4edd'}`,
              opacity: 0.45,
              animation: `floatParticle ${14 + (i % 7)}s linear infinite`,
              animationDelay: `-${(i % 5) * 2}s`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  root: {
    position: 'fixed',
    inset: 0,
    pointerEvents: 'none',
    overflow: 'hidden',
    zIndex: 0,
    background: 'radial-gradient(circle at 50% 0%, #101734 0%, #070913 78%)',
  },
  layer: {
    position: 'absolute',
    inset: '-6%',
    width: '112%',
    height: '112%',
    willChange: 'transform',
  },
  orbCyan: {
    position: 'absolute',
    top: '-80px',
    left: '10%',
    width: '560px',
    height: '560px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(0, 240, 255, 0.14) 0%, transparent 70%)',
    filter: 'blur(70px)',
    animation: 'pulseAura 10s ease-in-out infinite alternate',
  },
  orbPurple: {
    position: 'absolute',
    bottom: '-100px',
    right: '8%',
    width: '620px',
    height: '620px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(157, 78, 221, 0.16) 0%, transparent 70%)',
    filter: 'blur(75px)',
    animation: 'pulseAura 13s ease-in-out infinite alternate-reverse',
  },
  spotlight: {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '520px',
    height: '520px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(0, 240, 255, 0.08) 0%, rgba(157, 78, 221, 0.04) 45%, transparent 72%)',
    willChange: 'transform',
  },
  gridLayer: {
    position: 'absolute',
    inset: '-6%',
    backgroundImage: `
      linear-gradient(rgba(0, 240, 255, 0.032) 1px, transparent 1px),
      linear-gradient(90deg, rgba(0, 240, 255, 0.032) 1px, transparent 1px)
    `,
    backgroundSize: '48px 48px',
    maskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,0.9) 30%, transparent 88%)',
    WebkitMaskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,0.9) 30%, transparent 88%)',
    willChange: 'transform',
  },
};
