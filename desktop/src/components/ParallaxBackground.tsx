import React, { useEffect, useRef } from 'react';

interface ParallaxBackgroundProps {
  children?: React.ReactNode;
  variant?: 'lock' | 'dashboard';
}

export default function ParallaxBackground({
  children,
  variant = 'lock',
}: ParallaxBackgroundProps) {
  const layer1Ref = useRef<HTMLDivElement>(null);
  const layer2Ref = useRef<HTMLDivElement>(null);
  const particlesRef = useRef<HTMLDivElement>(null);
  const spotlightRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let targetX = 0;
    let targetY = 0;
    let currentX = 0;
    let currentY = 0;
    let spotX = window.innerWidth / 2;
    let spotY = window.innerHeight / 2;
    let targetSpotX = spotX;
    let targetSpotY = spotY;
    let animId = 0;

    const handleMouseMove = (e: MouseEvent) => {
      const { innerWidth, innerHeight } = window;
      targetX = (e.clientX / Math.max(1, innerWidth) - 0.5) * 2;
      targetY = (e.clientY / Math.max(1, innerHeight) - 0.5) * 2;
      targetSpotX = e.clientX;
      targetSpotY = e.clientY;
    };

    const updateParallax = () => {
      currentX += (targetX - currentX) * 0.06;
      currentY += (targetY - currentY) * 0.06;
      spotX += (targetSpotX - spotX) * 0.12;
      spotY += (targetSpotY - spotY) * 0.12;

      const mult = variant === 'dashboard' ? 0.55 : 1;

      if (layer1Ref.current) {
        layer1Ref.current.style.transform = `translate3d(${currentX * -14 * mult}px, ${currentY * -14 * mult}px, 0)`;
      }
      if (layer2Ref.current) {
        layer2Ref.current.style.transform = `translate3d(${currentX * -30 * mult}px, ${currentY * -30 * mult}px, 0)`;
      }
      if (particlesRef.current) {
        particlesRef.current.style.transform = `translate3d(${currentX * -54 * mult}px, ${currentY * -54 * mult}px, 0)`;
      }
      if (spotlightRef.current) {
        spotlightRef.current.style.transform = `translate3d(${spotX - 280}px, ${spotY - 280}px, 0)`;
      }

      animId = requestAnimationFrame(updateParallax);
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    animId = requestAnimationFrame(updateParallax);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(animId);
    };
  }, [variant]);

  const particleCount = variant === 'dashboard' ? 14 : 26;

  return (
    <div style={styles.container}>
      {/* Layer 1: Far Aurora Glows */}
      <div ref={layer1Ref} style={styles.auroraLayer}>
        <div style={styles.auroraBlob1} />
        <div style={styles.auroraBlob2} />
        <div style={styles.auroraBlob3} />
      </div>

      {/* Interactive GPU Cursor Spotlight Aura */}
      <div
        ref={spotlightRef}
        style={{
          ...styles.cursorSpotlight,
          opacity: variant === 'dashboard' ? 0.32 : 0.55,
        }}
      />

      {/* Layer 2: Cyber Grid & Rotating Orbital HUD Rings */}
      <div ref={layer2Ref} style={styles.midDepthLayer}>
        <div style={styles.cyberGrid} />
        <div
          style={{
            ...styles.orbitalRingOuter,
            opacity: variant === 'dashboard' ? 0.16 : 0.34,
          }}
        />
        <div
          style={{
            ...styles.orbitalRingInner,
            opacity: variant === 'dashboard' ? 0.14 : 0.28,
          }}
        />
      </div>

      {/* 3D Perspective Scrolling Horizon Plane (Lock Screen Depth Showcase) */}
      {variant === 'lock' && (
        <div style={styles.horizonPerspective}>
          <div style={styles.horizonPlane} />
        </div>
      )}

      {/* Layer 3: Floating Glowing Neon Data Particles */}
      <div ref={particlesRef} style={styles.particlesContainer}>
        {Array.from({ length: particleCount }).map((_, i) => (
          <div
            key={i}
            style={{
              ...styles.particle,
              left: `${(i * 4.3 + 2) % 96}%`,
              top: `${(i * 7.1 + 6) % 92}%`,
              width: `${(i % 3) * 2 + 2}px`,
              height: `${(i % 3) * 2 + 2}px`,
              backgroundColor: i % 3 === 0 ? '#00f2fe' : i % 3 === 1 ? '#7c3aed' : '#ff007f',
              boxShadow: `0 0 12px ${i % 3 === 0 ? '#00f2fe' : i % 3 === 1 ? '#7c3aed' : '#ff007f'}`,
              animationDuration: `${11 + (i % 8)}s`,
              animationDelay: `-${(i % 5) * 2.4}s`,
            }}
          />
        ))}
      </div>

      {/* HUD Tactical Corner Reticles */}
      <div style={styles.hudCornerTL} />
      <div style={styles.hudCornerTR} />
      <div style={styles.hudCornerBL} />
      <div style={styles.hudCornerBR} />

      {/* CRT Scanline & Obsidian Vignette */}
      <div style={styles.scanlineOverlay} />
      <div style={styles.vignetteOverlay} />

      {/* Content Mount */}
      <div style={styles.contentLayer}>{children}</div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  container: {
    position: 'relative',
    width: '100vw',
    height: '100vh',
    overflow: 'hidden',
    backgroundColor: '#050711',
  },
  auroraLayer: {
    position: 'absolute',
    inset: '-8%',
    width: '116%',
    height: '116%',
    pointerEvents: 'none',
    willChange: 'transform',
  },
  auroraBlob1: {
    position: 'absolute',
    top: '12%',
    left: '8%',
    width: '680px',
    height: '680px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(0, 242, 254, 0.2) 0%, rgba(0, 242, 254, 0) 70%)',
    filter: 'blur(75px)',
    animation: 'pulseAurora 9s ease-in-out infinite alternate',
  },
  auroraBlob2: {
    position: 'absolute',
    bottom: '8%',
    right: '12%',
    width: '760px',
    height: '760px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(124, 58, 237, 0.24) 0%, rgba(124, 58, 237, 0) 70%)',
    filter: 'blur(85px)',
    animation: 'pulseAurora 12s ease-in-out infinite alternate-reverse',
  },
  auroraBlob3: {
    position: 'absolute',
    top: '38%',
    right: '36%',
    width: '540px',
    height: '540px',
    borderRadius: '50%',
    background: 'radial-gradient(circle, rgba(255, 0, 127, 0.13) 0%, rgba(255, 0, 127, 0) 70%)',
    filter: 'blur(75px)',
    animation: 'pulseAurora 8s ease-in-out infinite alternate',
  },
  cursorSpotlight: {
    position: 'fixed',
    top: 0,
    left: 0,
    width: '560px',
    height: '560px',
    borderRadius: '50%',
    background:
      'radial-gradient(circle, rgba(0, 240, 255, 0.14) 0%, rgba(168, 85, 247, 0.08) 38%, rgba(0, 0, 0, 0) 72%)',
    pointerEvents: 'none',
    willChange: 'transform',
    zIndex: 1,
  },
  midDepthLayer: {
    position: 'absolute',
    inset: '-6%',
    width: '112%',
    height: '112%',
    pointerEvents: 'none',
    willChange: 'transform',
    zIndex: 1,
  },
  cyberGrid: {
    position: 'absolute',
    inset: 0,
    backgroundImage: `
      linear-gradient(rgba(0, 242, 254, 0.045) 1px, transparent 1px),
      linear-gradient(90deg, rgba(0, 242, 254, 0.045) 1px, transparent 1px)
    `,
    backgroundSize: '54px 54px',
    opacity: 0.72,
    maskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 82%)',
    WebkitMaskImage: 'radial-gradient(ellipse at center, rgba(0,0,0,1) 30%, rgba(0,0,0,0) 82%)',
  },
  orbitalRingOuter: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: '780px',
    height: '780px',
    marginTop: '-390px',
    marginLeft: '-390px',
    borderRadius: '50%',
    border: '1px dashed rgba(0, 240, 255, 0.25)',
    animation: 'spinSlow 55s linear infinite',
  },
  orbitalRingInner: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    width: '520px',
    height: '520px',
    marginTop: '-260px',
    marginLeft: '-260px',
    borderRadius: '50%',
    border: '1px solid rgba(168, 85, 247, 0.25)',
    borderTopColor: 'rgba(0, 240, 255, 0.55)',
    animation: 'spinSlow 36s linear infinite reverse',
  },
  horizonPerspective: {
    position: 'absolute',
    bottom: 0,
    left: '-15%',
    width: '130%',
    height: '42%',
    perspective: '700px',
    pointerEvents: 'none',
    overflow: 'hidden',
    zIndex: 1,
    maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 15%, rgba(0,0,0,0) 95%)',
    WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85) 15%, rgba(0,0,0,0) 95%)',
  },
  horizonPlane: {
    width: '100%',
    height: '200%',
    transformOrigin: 'center top',
    transform: 'rotateX(66deg)',
    backgroundImage: `
      linear-gradient(rgba(0, 240, 255, 0.16) 1px, transparent 1px),
      linear-gradient(90deg, rgba(168, 85, 247, 0.14) 1px, transparent 1px)
    `,
    backgroundSize: '64px 64px',
    animation: 'gridScroll 10s linear infinite',
  },
  particlesContainer: {
    position: 'absolute',
    inset: 0,
    pointerEvents: 'none',
    willChange: 'transform',
    zIndex: 2,
  },
  particle: {
    position: 'absolute',
    borderRadius: '50%',
    opacity: 0.65,
    animation: 'floatDrift linear infinite',
  },
  hudCornerTL: {
    position: 'fixed',
    top: '12px',
    left: '12px',
    width: '20px',
    height: '20px',
    borderTop: '2px solid rgba(0, 240, 255, 0.45)',
    borderLeft: '2px solid rgba(0, 240, 255, 0.45)',
    pointerEvents: 'none',
    zIndex: 5,
  },
  hudCornerTR: {
    position: 'fixed',
    top: '12px',
    right: '12px',
    width: '20px',
    height: '20px',
    borderTop: '2px solid rgba(0, 240, 255, 0.45)',
    borderRight: '2px solid rgba(0, 240, 255, 0.45)',
    pointerEvents: 'none',
    zIndex: 5,
  },
  hudCornerBL: {
    position: 'fixed',
    bottom: '12px',
    left: '12px',
    width: '20px',
    height: '20px',
    borderBottom: '2px solid rgba(168, 85, 247, 0.45)',
    borderLeft: '2px solid rgba(168, 85, 247, 0.45)',
    pointerEvents: 'none',
    zIndex: 5,
  },
  hudCornerBR: {
    position: 'fixed',
    bottom: '12px',
    right: '12px',
    width: '20px',
    height: '20px',
    borderBottom: '2px solid rgba(168, 85, 247, 0.45)',
    borderRight: '2px solid rgba(168, 85, 247, 0.45)',
    pointerEvents: 'none',
    zIndex: 5,
  },
  scanlineOverlay: {
    position: 'absolute',
    inset: 0,
    backgroundImage:
      'repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.14), rgba(0, 0, 0, 0.14) 1px, transparent 1px, transparent 3px)',
    pointerEvents: 'none',
    opacity: 0.28,
    zIndex: 2,
  },
  vignetteOverlay: {
    position: 'absolute',
    inset: 0,
    background: 'radial-gradient(ellipse at center, rgba(5, 7, 17, 0) 48%, rgba(5, 7, 17, 0.85) 100%)',
    pointerEvents: 'none',
    zIndex: 3,
  },
  contentLayer: {
    position: 'relative',
    width: '100%',
    height: '100%',
    zIndex: 4,
  },
};
