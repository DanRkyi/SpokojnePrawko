/** Dashboard symbols, drawn on canvas so the 3D cabin and the page share them. */
export type IconId = "position" | "low" | "high" | "fogRear" | "fogFront" | "left" | "right" | "hazard" | "horn";

export const iconColour: Record<IconId, string> = {
  position: "#2ee07f",
  low: "#2ee07f",
  high: "#3d8bff",
  fogRear: "#ffb000",
  fogFront: "#2ee07f",
  left: "#2ee07f",
  right: "#2ee07f",
  hazard: "#ff4a4a",
  horn: "#ffffff",
};

/** Draws a symbol centred at x, y inside a square of the given size. */
export function drawIcon(ctx: CanvasRenderingContext2D, id: IconId, x: number, y: number, size: number, colour: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const line = (...points: number[]) => {
    ctx.beginPath();
    ctx.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    ctx.stroke();
  };
  // Lamp body; side 1 faces right, -1 faces left.
  const lamp = (cx: number, side: number, scale = 1) => {
    ctx.beginPath();
    ctx.moveTo(cx, -28 * scale);
    ctx.bezierCurveTo(cx + side * 46 * scale, -28 * scale, cx + side * 46 * scale, 28 * scale, cx, 28 * scale);
    ctx.closePath();
    ctx.stroke();
  };
  if (id === "low" || id === "high") {
    lamp(4, 1);
    for (const row of [-24, -8, 8, 24]) line(-10, row, -42, row + (id === "low" ? 12 : 0));
  } else if (id === "position") {
    lamp(-12, -1, 0.6);
    lamp(12, 1, 0.6);
    for (const side of [-1, 1]) for (const row of [-18, 0, 18]) line(side * 42, row * 0.7, side * 52, row * 1.3);
  } else if (id === "fogFront" || id === "fogRear") {
    const side = id === "fogFront" ? 1 : -1;
    lamp(side * 4, side);
    for (const row of [-20, 0, 20]) line(side * -8, row, side * -46, row + (id === "fogFront" ? 10 : 0));
    ctx.beginPath();
    ctx.moveTo(side * -26, -36);
    ctx.bezierCurveTo(side * -40, -14, side * -12, 6, side * -26, 40);
    ctx.stroke();
  } else if (id === "left" || id === "right") {
    const side = id === "left" ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(side * 44, 0);
    ctx.lineTo(side * 2, -36);
    ctx.lineTo(side * 2, -16);
    ctx.lineTo(side * -40, -16);
    ctx.lineTo(side * -40, 16);
    ctx.lineTo(side * 2, 16);
    ctx.lineTo(side * 2, 36);
    ctx.closePath();
    ctx.fill();
  } else if (id === "hazard") {
    for (const scale of [1, 0.48]) {
      ctx.beginPath();
      ctx.moveTo(0, -44 * scale);
      ctx.lineTo(46 * scale, 34 * scale);
      ctx.lineTo(-46 * scale, 34 * scale);
      ctx.closePath();
      ctx.stroke();
    }
  } else {
    // Horn
    ctx.beginPath();
    ctx.moveTo(-40, -8);
    ctx.lineTo(4, -8);
    ctx.quadraticCurveTo(26, -10, 36, -28);
    ctx.lineTo(36, 28);
    ctx.quadraticCurveTo(26, 10, 4, 8);
    ctx.lineTo(-40, 8);
    ctx.closePath();
    ctx.stroke();
    line(-22, 8, -22, 22, 0, 22, 0, 8);
  }
  ctx.restore();
}
