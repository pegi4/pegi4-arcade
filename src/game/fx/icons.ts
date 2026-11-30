// Vector resource icons drawn with Canvas2D (no emoji/font dependency).
export type IconKind = 'log' | 'plank' | 'stone' | 'gold' | 'meat' | 'brick' | 'star' | 'statue' | 'wall' | 'up' | 'saw' | 'lock' | 'bow' | 'cata' | 'hand';

export function drawIcon(ctx: CanvasRenderingContext2D, kind: IconKind, cx: number, cy: number, s: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const o = s * 0.08;
  ctx.lineWidth = o;
  ctx.strokeStyle = 'rgba(60,35,15,0.9)';
  switch (kind) {
    case 'log': {
      ctx.fillStyle = '#8a5a2e';
      ctx.beginPath();
      ctx.roundRect(-s * 0.45, -s * 0.22, s * 0.8, s * 0.44, s * 0.2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f0c98e';
      ctx.beginPath();
      ctx.ellipse(s * 0.33, 0, s * 0.14, s * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(s * 0.33, 0, s * 0.05, s * 0.09, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'plank': {
      ctx.fillStyle = '#e8b877';
      for (let i = 0; i < 2; i++) {
        ctx.beginPath();
        ctx.roundRect(-s * 0.45, -s * 0.28 + i * s * 0.3, s * 0.9, s * 0.24, s * 0.05);
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
    case 'stone': {
      ctx.fillStyle = '#a3acb6';
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, s * 0.25);
      ctx.lineTo(-s * 0.3, -s * 0.15);
      ctx.lineTo(0, -s * 0.32);
      ctx.lineTo(s * 0.35, -s * 0.12);
      ctx.lineTo(s * 0.42, s * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(40,45,55,0.9)';
      ctx.stroke();
      ctx.fillStyle = '#d6dde4';
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, -s * 0.1);
      ctx.lineTo(0, -s * 0.22);
      ctx.lineTo(s * 0.1, -s * 0.05);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'gold': {
      ctx.fillStyle = '#ffc93c';
      ctx.strokeStyle = 'rgba(140,85,0,0.95)';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = 'rgba(180,110,0,0.7)';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fff2b0';
      ctx.beginPath();
      ctx.arc(-s * 0.12, -s * 0.12, s * 0.07, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'meat': {
      ctx.fillStyle = '#c8553d';
      ctx.beginPath();
      ctx.ellipse(-s * 0.1, 0, s * 0.3, s * 0.24, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff3e0';
      ctx.beginPath();
      ctx.roundRect(s * 0.12, -s * 0.05, s * 0.28, s * 0.1, s * 0.05);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'brick': {
      for (let i = 0; i < 2; i++) {
        ctx.fillStyle = i ? '#e06a4a' : '#c24a32';
        ctx.strokeStyle = 'rgba(90,30,15,0.95)';
        ctx.beginPath();
        ctx.roundRect(-s * 0.42 + i * s * 0.1, -s * 0.26 + i * s * 0.26, s * 0.74, s * 0.24, s * 0.04);
        ctx.fill();
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,220,200,0.7)';
      ctx.lineWidth = s * 0.04;
      ctx.beginPath();
      ctx.moveTo(-s * 0.05, -s * 0.24);
      ctx.lineTo(-s * 0.05, -s * 0.04);
      ctx.moveTo(s * 0.05, s * 0.02);
      ctx.lineTo(s * 0.05, s * 0.22);
      ctx.stroke();
      break;
    }
    case 'wall': {
      ctx.fillStyle = '#c58a4e';
      ctx.strokeStyle = 'rgba(60,35,15,0.9)';
      for (let i = 0; i < 4; i++) {
        const x = -s * 0.36 + i * s * 0.24;
        ctx.beginPath();
        ctx.moveTo(x - s * 0.1, s * 0.38);
        ctx.lineTo(x - s * 0.1, -s * 0.2);
        ctx.lineTo(x, -s * 0.38);
        ctx.lineTo(x + s * 0.1, -s * 0.2);
        ctx.lineTo(x + s * 0.1, s * 0.38);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#8a5a2e';
      ctx.fillRect(-s * 0.46, s * 0.02, s * 0.92, s * 0.1);
      break;
    }
    case 'star': {
      ctx.fillStyle = '#ffd23f';
      ctx.strokeStyle = 'rgba(140,85,0,0.95)';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i / 10) * Math.PI * 2;
        const r = i % 2 ? s * 0.19 : s * 0.44;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff6c8';
      ctx.beginPath();
      ctx.arc(-s * 0.08, -s * 0.1, s * 0.06, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'statue': {
      ctx.fillStyle = '#b3bcc6';
      ctx.strokeStyle = 'rgba(40,45,55,0.9)';
      ctx.beginPath();
      ctx.roundRect(-s * 0.3, s * 0.12, s * 0.6, s * 0.28, s * 0.04);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffc93c';
      ctx.strokeStyle = 'rgba(140,85,0,0.95)';
      ctx.beginPath();
      ctx.roundRect(-s * 0.14, -s * 0.18, s * 0.28, s * 0.3, s * 0.05);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -s * 0.28, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = s * 0.07;
      ctx.beginPath();
      ctx.moveTo(s * 0.12, -s * 0.12);
      ctx.lineTo(s * 0.32, -s * 0.42);
      ctx.stroke();
      break;
    }
    case 'up': {
      ctx.fillStyle = '#5ad15a';
      ctx.strokeStyle = 'rgba(20,80,20,0.9)';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.42);
      ctx.lineTo(s * 0.38, 0);
      ctx.lineTo(s * 0.15, 0);
      ctx.lineTo(s * 0.15, s * 0.4);
      ctx.lineTo(-s * 0.15, s * 0.4);
      ctx.lineTo(-s * 0.15, 0);
      ctx.lineTo(-s * 0.38, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'saw': {
      ctx.fillStyle = '#dfe6ee';
      ctx.strokeStyle = 'rgba(50,60,70,0.9)';
      ctx.beginPath();
      const teeth = 12;
      for (let i = 0; i < teeth * 2; i++) {
        const a = (i / (teeth * 2)) * Math.PI * 2;
        const r = i % 2 ? s * 0.32 : s * 0.42;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#555b66';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'lock': {
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = s * 0.1;
      ctx.beginPath();
      ctx.arc(0, -s * 0.08, s * 0.2, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(-s * 0.3, -s * 0.08, s * 0.6, s * 0.45, s * 0.08);
      ctx.fill();
      break;
    }
    case 'bow': {
      ctx.strokeStyle = '#7a4b2a';
      ctx.lineWidth = s * 0.1;
      ctx.beginPath();
      ctx.arc(-s * 0.1, 0, s * 0.38, -Math.PI / 2.4, Math.PI / 2.4);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = s * 0.04;
      ctx.beginPath();
      ctx.moveTo(s * 0.0, -s * 0.36);
      ctx.lineTo(s * 0.0, s * 0.36);
      ctx.moveTo(-s * 0.35, 0);
      ctx.lineTo(s * 0.4, 0);
      ctx.stroke();
      break;
    }
    case 'cata': {
      ctx.fillStyle = '#8a5a2e';
      ctx.beginPath();
      ctx.roundRect(-s * 0.4, s * 0.1, s * 0.8, s * 0.18, s * 0.04);
      ctx.fill();
      ctx.strokeStyle = '#c58a4e';
      ctx.lineWidth = s * 0.1;
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, s * 0.1);
      ctx.lineTo(s * 0.3, -s * 0.3);
      ctx.stroke();
      ctx.fillStyle = '#a3acb6';
      ctx.beginPath();
      ctx.arc(s * 0.32, -s * 0.36, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'hand': {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.3, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

/** SVG data-URL of an icon for use in the React HUD. */
const cache = new Map<string, string>();
export function iconUrl(kind: IconKind, px = 64): string {
  const key = `${kind}:${px}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const ctx = c.getContext('2d')!;
  drawIcon(ctx, kind, px / 2, px / 2, px);
  const url = c.toDataURL('image/png');
  cache.set(key, url);
  return url;
}
