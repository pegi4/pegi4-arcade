// Lucky Wheel: slices are drawn as big as their real odds, listed below the wheel.
import { useEffect, useMemo, useState } from 'react';
import type { Game } from '../Game';
import type { HudState, HudWheel } from '../state';

/** Slices with their middle and size in degrees, clockwise from the top. */
function sliceAngles(slices: HudWheel['slices']) {
  let a = 0;
  return slices.map((sl) => {
    const size = sl.odds * 360;
    const mid = a + size / 2;
    a += size;
    return { ...sl, mid, size };
  });
}

const pct = (p: number) => `${(p * 100).toFixed(1)}%`;

export function LuckyWheel({ wheel, game }: { wheel: NonNullable<HudState['wheel']>; game: Game }) {
  const slices = useMemo(() => sliceAngles(wheel.slices), [wheel.slices]);
  const [angle, setAngle] = useState(0);
  const spinning = wheel.result !== null;
  const [left, setLeft] = useState(wheel.readyIn);
  useEffect(() => setLeft(wheel.readyIn), [wheel.readyIn]);
  useEffect(() => {
    if (spinning || left <= 0) return;
    const t = setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [spinning, left]);
  useEffect(() => {
    if (wheel.result === null) return;
    // land the winning slice under the pointer (top), after 6 full turns
    const won = slices[wheel.result];
    const target = 360 * 7 - (won.mid + (Math.random() - 0.5) * won.size * 0.7);
    const kick = window.setTimeout(() => setAngle(target), 40);
    // ticks that slow down with the wheel
    const timers: number[] = [];
    let t = 0;
    for (let k = 0; k < 34; k++) {
      t += 40 + k * k * 2.6;
      if (t > 4300) break;
      timers.push(window.setTimeout(() => game.sfx.combo(1 + (k % 6)), t));
    }
    const done = window.setTimeout(() => game.claimWheel(), 4700);
    return () => {
      timers.forEach((x) => clearTimeout(x));
      clearTimeout(done);
      clearTimeout(kick);
    };
  }, [wheel.result, slices, game]);
  const grad = slices.map((sl) => `${sl.color} ${sl.mid - sl.size / 2}deg ${sl.mid + sl.size / 2}deg`).join(', ');
  const ready = left <= 0;
  return (
    <div className="modal-bg" data-ui onClick={() => game.closeWheel()}>
      <div className="modal wheel" onClick={(e) => e.stopPropagation()}>
        <h3>Lucky Wheel</h3>
        <div className="wheel-box">
          <div className="wheel-pointer" />
          <div className="wheel-disc" style={{ background: `conic-gradient(${grad})`, transform: `rotate(${angle}deg)`, transition: spinning ? 'transform 4.4s cubic-bezier(0.12, 0.85, 0.18, 1)' : 'none' }}>
            {slices.map((sl, i) => (
              <span key={i} className={`wheel-label${sl.size < 30 ? ' thin' : ''}`} style={{ transform: `translate(-50%, -50%) rotate(${sl.mid}deg) translateY(-36cqw)` }}>
                {sl.icon}
              </span>
            ))}
          </div>
          <div className="wheel-hub" />
        </div>
        <div className="wheel-odds">
          {slices.map((sl, i) => (
            <span key={i}>
              <i style={{ background: sl.color }} />
              {sl.icon} {sl.label}
              <b>{pct(sl.odds)}</b>
            </span>
          ))}
        </div>
        {wheel.luck > 0 && <p className="modal-foot">🍀 Lucky Charm {wheel.luck}: less plain gold, more jackpots and stars</p>}
        {spinning ? (
          <p className="wheel-msg">Spinning…</p>
        ) : ready ? (
          <button className="btn primary big" onClick={() => game.spinWheel()}>
            SPIN! (free)
          </button>
        ) : (
          <p className="wheel-msg">
            Next free spin in {Math.floor(left / 60)}:{String(Math.floor(left % 60)).padStart(2, '0')}
          </p>
        )}
        {!spinning && (
          <button className="btn" onClick={() => game.closeWheel()}>
            Close
          </button>
        )}
      </div>
    </div>
  );
}
