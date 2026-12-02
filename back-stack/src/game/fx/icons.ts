// Vector resource icons drawn with Canvas2D (no emoji/font dependency).
export type IconKind = 'log' | 'plank' | 'stone' | 'gold' | 'meat' | 'brick' | 'crystal' | 'gem' | 'ore' | 'goldbar' | 'obsidian' | 'rune' | 'pearl' | 'fish' | 'wheel' | 'chest' | 'horn' | 'spire' | 'star' | 'statue' | 'wall' | 'up' | 'saw' | 'lock' | 'bow' | 'cata' | 'hand';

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
    case 'crystal': {
      const shard = (x: number, y: number, w: number, h: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(x, y - h);
        ctx.lineTo(x + w, y - h * 0.35);
        ctx.lineTo(x + w * 0.7, y + h * 0.5);
        ctx.lineTo(x - w * 0.7, y + h * 0.5);
        ctx.lineTo(x - w, y - h * 0.35);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      };
      ctx.strokeStyle = 'rgba(40,20,90,0.9)';
      shard(-s * 0.2, s * 0.08, s * 0.14, s * 0.3, '#8f5bff');
      shard(s * 0.2, s * 0.1, s * 0.13, s * 0.26, '#7c4dff');
      shard(0, -s * 0.02, s * 0.17, s * 0.42, '#b388ff');
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillRect(-s * 0.04, -s * 0.3, s * 0.05, s * 0.22);
      break;
    }
    case 'gem': {
      ctx.strokeStyle = 'rgba(90,10,70,0.95)';
      ctx.fillStyle = '#ff4fd8';
      ctx.beginPath();
      ctx.moveTo(-s * 0.4, -s * 0.12);
      ctx.lineTo(-s * 0.22, -s * 0.34);
      ctx.lineTo(s * 0.22, -s * 0.34);
      ctx.lineTo(s * 0.4, -s * 0.12);
      ctx.lineTo(0, s * 0.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffa8ef';
      ctx.beginPath();
      ctx.moveTo(-s * 0.4, -s * 0.12);
      ctx.lineTo(s * 0.4, -s * 0.12);
      ctx.lineTo(0, s * 0.4);
      ctx.closePath();
      ctx.globalAlpha = 0.45;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(-s * 0.16, -s * 0.3, s * 0.08, s * 0.12);
      break;
    }
    case 'ore': {
      ctx.fillStyle = '#9aa3b0';
      ctx.beginPath();
      ctx.moveTo(-s * 0.4, s * 0.1);
      ctx.lineTo(-s * 0.2, -s * 0.32);
      ctx.lineTo(s * 0.22, -s * 0.36);
      ctx.lineTo(s * 0.42, s * 0.02);
      ctx.lineTo(s * 0.2, s * 0.34);
      ctx.lineTo(-s * 0.22, s * 0.32);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffd23f';
      for (const [x, y, r] of [[-0.1, -0.1, 0.09], [0.16, 0.06, 0.07], [-0.02, 0.16, 0.06], [0.12, -0.2, 0.05]]) {
        ctx.beginPath();
        ctx.arc(x * s, y * s, r * s, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'goldbar': {
      ctx.strokeStyle = 'rgba(110,70,0,0.95)';
      ctx.fillStyle = '#ffc21a';
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, s * 0.2);
      ctx.lineTo(-s * 0.26, -s * 0.16);
      ctx.lineTo(s * 0.26, -s * 0.16);
      ctx.lineTo(s * 0.42, s * 0.2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fff1a0';
      ctx.fillRect(-s * 0.2, -s * 0.12, s * 0.34, s * 0.06);
      break;
    }
    case 'obsidian': {
      ctx.strokeStyle = 'rgba(20,10,20,0.95)';
      ctx.fillStyle = '#2a2230';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.42);
      ctx.lineTo(s * 0.28, s * 0.3);
      ctx.lineTo(-s * 0.28, s * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#ff5a1f';
      ctx.lineWidth = s * 0.05;
      ctx.beginPath();
      ctx.moveTo(-s * 0.05, -s * 0.2);
      ctx.lineTo(s * 0.06, 0);
      ctx.lineTo(-s * 0.04, s * 0.2);
      ctx.stroke();
      break;
    }
    case 'rune': {
      ctx.strokeStyle = 'rgba(20,10,40,0.95)';
      ctx.fillStyle = '#2b2140';
      ctx.beginPath();
      ctx.roundRect(-s * 0.32, -s * 0.38, s * 0.64, s * 0.76, s * 0.12);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#6ef0ff';
      ctx.lineWidth = s * 0.07;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.24);
      ctx.lineTo(0, s * 0.24);
      ctx.moveTo(0, -s * 0.06);
      ctx.lineTo(s * 0.16, -s * 0.2);
      ctx.moveTo(0, s * 0.06);
      ctx.lineTo(-s * 0.16, -s * 0.08);
      ctx.stroke();
      break;
    }
    case 'pearl': {
      const g = ctx.createRadialGradient(-s * 0.12, -s * 0.12, s * 0.04, 0, 0, s * 0.36);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.6, '#f3e8ff');
      g.addColorStop(1, '#c9b8e8');
      ctx.fillStyle = g;
      ctx.strokeStyle = 'rgba(70,50,100,0.9)';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.34, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'fish': {
      ctx.strokeStyle = 'rgba(10,50,90,0.95)';
      ctx.fillStyle = '#6ec6ff';
      ctx.beginPath();
      ctx.ellipse(s * 0.06, 0, s * 0.3, s * 0.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#3a8ad0';
      ctx.beginPath();
      ctx.moveTo(-s * 0.22, 0);
      ctx.lineTo(-s * 0.42, -s * 0.18);
      ctx.lineTo(-s * 0.42, s * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#111';
      ctx.beginPath();
      ctx.arc(s * 0.22, -s * 0.04, s * 0.04, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'wheel': {
      const cols = ['#ffc93c', '#ff7a59', '#b14dff', '#7ae582', '#6ec6ff', '#ff3b6b'];
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = cols[i];
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, s * 0.42, (i / 6) * Math.PI * 2, ((i + 1) / 6) * Math.PI * 2);
        ctx.closePath();
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.42, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'chest': {
      ctx.fillStyle = '#c58a4e';
      ctx.beginPath();
      ctx.roundRect(-s * 0.42, -s * 0.06, s * 0.84, s * 0.4, s * 0.06);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#a86c35';
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, -s * 0.06);
      ctx.quadraticCurveTo(-s * 0.42, -s * 0.36, -s * 0.2, -s * 0.36);
      ctx.lineTo(s * 0.2, -s * 0.36);
      ctx.quadraticCurveTo(s * 0.42, -s * 0.36, s * 0.42, -s * 0.06);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.roundRect(-s * 0.1, -s * 0.14, s * 0.2, s * 0.22, s * 0.05);
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'spire': {
      const drum = (y: number, w: number, h: number, col: string) => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.roundRect(-w / 2, y, w, h, s * 0.04);
        ctx.fill();
        ctx.stroke();
      };
      drum(s * 0.24, s * 0.74, s * 0.2, '#b3bcc6');
      drum(s * 0.02, s * 0.54, s * 0.22, '#e8b877');
      drum(-s * 0.18, s * 0.42, s * 0.2, '#e85ae0');
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.5);
      ctx.lineTo(s * 0.2, -s * 0.18);
      ctx.lineTo(-s * 0.2, -s * 0.18);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'horn': {
      ctx.fillStyle = '#f2dfb4';
      ctx.beginPath();
      ctx.moveTo(-s * 0.42, s * 0.1);
      ctx.quadraticCurveTo(-s * 0.1, s * 0.5, s * 0.16, s * 0.02);
      ctx.lineTo(s * 0.12, -s * 0.36);
      ctx.lineTo(s * 0.46, -s * 0.06);
      ctx.quadraticCurveTo(s * 0.24, s * 0.5, -s * 0.12, s * 0.42);
      ctx.quadraticCurveTo(-s * 0.36, s * 0.36, -s * 0.42, s * 0.1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0a92b';
      ctx.beginPath();
      ctx.ellipse(s * 0.29, -s * 0.21, s * 0.26, s * 0.12, Math.PI * 0.23, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#c0392b';
      ctx.beginPath();
      ctx.moveTo(-s * 0.2, s * 0.24);
      ctx.lineTo(-s * 0.2, s * 0.4);
      ctx.moveTo(0, s * 0.16);
      ctx.lineTo(s * 0.08, s * 0.36);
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
