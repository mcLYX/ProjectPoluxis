/**
 * 小图软件模糊：不依赖 CanvasRenderingContext2D.filter。
 * iOS Safari 对 ctx.filter 支持不稳定，菜单背景统一走这里保证跨端一致。
 * 输入图很小（约 48–96px 宽），两遍可分离 box blur 成本可忽略。
 */
export function applySmallCanvasBlur(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  radius = 2,
  passes = 2,
): void {
  if (width <= 0 || height <= 0 || radius <= 0) return;
  const image = ctx.getImageData(0, 0, width, height);
  const src = image.data;
  const tmp = new Uint8ClampedArray(src.length);
  const channels = 4;
  const windowSize = radius * 2 + 1;

  const blurPass = (input: Uint8ClampedArray, output: Uint8ClampedArray, horizontal: boolean) => {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        for (let d = -radius; d <= radius; d++) {
          const sx = horizontal ? Math.min(width - 1, Math.max(0, x + d)) : x;
          const sy = horizontal ? y : Math.min(height - 1, Math.max(0, y + d));
          const i = (sy * width + sx) * channels;
          r += input[i];
          g += input[i + 1];
          b += input[i + 2];
          a += input[i + 3];
        }
        const o = (y * width + x) * channels;
        output[o] = r / windowSize;
        output[o + 1] = g / windowSize;
        output[o + 2] = b / windowSize;
        output[o + 3] = a / windowSize;
      }
    }
  };

  for (let pass = 0; pass < passes; pass++) {
    blurPass(src, tmp, true);
    blurPass(tmp, src, false);
  }
  ctx.putImageData(image, 0, 0);
}
