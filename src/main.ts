import './styles.css';
import { Game } from './game/Game';
import { loadAssets } from './core/Assets';

const canvas = document.querySelector<HTMLCanvasElement>('#game-canvas');
if (!canvas) throw new Error('Missing #game-canvas element.');

function showFatal(message: string): void {
  const boot = document.querySelector('#boot') ?? document.body.appendChild(document.createElement('div'));
  boot.className = 'screen-card';
  boot.id = 'boot';
  boot.innerHTML = `<div class="logo">Cork<span>Neven</span></div><div class="boot-sub">${message}</div>`;
}

const gl = document.createElement('canvas').getContext('webgl2');
if (!gl) {
  showFatal('This game needs WebGL 2. Enable hardware acceleration or try an up-to-date browser.');
} else {
  // Let the boot card paint before the (synchronous) terrain build.
  requestAnimationFrame(() =>
    setTimeout(async () => {
      try {
        const fill = document.querySelector<HTMLElement>('#boot-bar-fill');
        const status = document.querySelector<HTMLElement>('#boot-status');
        const assets = await loadAssets((f) => {
          if (fill) fill.style.width = `${(f * 85).toFixed(0)}%`;
        });
        if (fill) fill.style.width = '92%';
        if (status) status.textContent = 'Grooming the park…';
        // Let the bar paint before the synchronous terrain build.
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
        const game = new Game(canvas, assets);
        game.start();
        if (import.meta.hot) import.meta.hot.dispose(() => game.dispose());
      } catch (err) {
        console.error(err);
        showFatal('Something went wrong while loading. Please reload the page.');
      }
    }, 30),
  );
}
