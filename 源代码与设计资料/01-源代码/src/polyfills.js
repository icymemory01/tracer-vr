/**
 * 运行时兼容补丁：为旧版移动浏览器补齐 CanvasRenderingContext2D.roundRect。
 * （贴图与 PC 屏幕绘制大量使用圆角矩形；Safari 16 以下 / 旧 Android WebView 没有该 API）
 */
if (
  typeof CanvasRenderingContext2D !== 'undefined' &&
  typeof CanvasRenderingContext2D.prototype.roundRect !== 'function'
) {
  CanvasRenderingContext2D.prototype.roundRect = function roundRect(x, y, w, h, radii) {
    let r = 0;
    if (typeof radii === 'number') r = radii;
    else if (Array.isArray(radii) && radii.length) r = Number(radii[0]) || 0;
    else if (radii && typeof radii === 'object') r = Number(radii.x || radii.topLeft || 0) || 0;
    r = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    const right = x + w;
    const bottom = y + h;
    this.moveTo(x + r, y);
    this.lineTo(right - r, y);
    this.quadraticCurveTo(right, y, right, y + r);
    this.lineTo(right, bottom - r);
    this.quadraticCurveTo(right, bottom, right - r, bottom);
    this.lineTo(x + r, bottom);
    this.quadraticCurveTo(x, bottom, x, bottom - r);
    this.lineTo(x, y + r);
    this.quadraticCurveTo(x, y, x + r, y);
    this.closePath();
  };
}
