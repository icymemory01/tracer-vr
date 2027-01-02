import './polyfills.js';
import { Scene3D } from './scene/scene.js';
import { App } from './app.js';
import { UI } from './ui/ui.js';
import { buildReport, renderReportHtml } from './core/report.js';

function boot() {
  const scene3d = new Scene3D();
  const app = new App();
  const ui = new UI(app);
  try {
    app.init(scene3d, ui);
  } catch (err) {
    console.error('[tracer-vr] 初始化失败：', err);
    const viewport = document.getElementById('viewport');
    if (viewport) {
      viewport.innerHTML = `
        <div style="position:absolute;inset:0;display:grid;place-items:center;padding:24px;text-align:center;color:#cfe2f6;font-family:'Microsoft YaHei',sans-serif">
          <div style="max-width:520px">
            <div style="font-size:18px;font-weight:800;margin-bottom:8px">3D 场景初始化失败</div>
            <div style="font-size:13px;line-height:1.8;color:#93a7bd">请确认浏览器已启用 WebGL（建议使用最新版 Edge / Chrome），并刷新页面重试。<br/>错误信息：${String(err?.message || err)}</div>
          </div>
        </div>`;
    }
  }
  // 便于调试与自动化检查
  window.__tracerApp = app;
  window.__tracerScene = scene3d;
  window.__tracerReport = { buildReport, renderReportHtml };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
