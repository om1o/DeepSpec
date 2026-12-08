import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type Webcam from "react-webcam";
import { CropBox } from "./CropBox";
import { viewportBoxToNormalized } from "./cropBoxGeometry";

describe("viewportBoxToNormalized", () => {
  it("maps directly when the video and viewport share an aspect ratio", () => {
    // 1000x1000 video shown in a 500x500 viewport -> uniform 0.5 scale, no crop.
    const box = viewportBoxToNormalized({ left: 100, top: 100, width: 200, height: 200 }, 500, 500, 1000, 1000);
    expect(box.x).toBeCloseTo(0.2, 5);
    expect(box.y).toBeCloseTo(0.2, 5);
    expect(box.width).toBeCloseTo(0.4, 5);
    expect(box.height).toBeCloseTo(0.4, 5);
  });

  it("inverts object-fit: cover cropping for a wide video in a tall viewport", () => {
    // 2000x1000 video, 500x1000 viewport -> scale 1, video overflows horizontally and is
    // centered, so the visible viewport is the middle 25% of the frame width.
    const box = viewportBoxToNormalized({ left: 0, top: 0, width: 500, height: 1000 }, 500, 1000, 2000, 1000);
    expect(box.x).toBeCloseTo(0.375, 5);
    expect(box.y).toBeCloseTo(0, 5);
    expect(box.width).toBeCloseTo(0.25, 5);
    expect(box.height).toBeCloseTo(1, 5);
  });

  it("clamps out-of-bounds boxes into the normalized [0,1] range", () => {
    const box = viewportBoxToNormalized({ left: -50, top: -50, width: 10_000, height: 10_000 }, 500, 500, 1000, 1000);
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
    expect(box.width).toBeLessThanOrEqual(1);
    expect(box.height).toBeLessThanOrEqual(1);
    expect(box.x + box.width).toBeLessThanOrEqual(1);
    expect(box.y + box.height).toBeLessThanOrEqual(1);
  });

  it("falls back safely when video dimensions are zero", () => {
    const box = viewportBoxToNormalized({ left: 0, top: 0, width: 100, height: 100 }, 500, 500, 0, 0);
    expect(Number.isFinite(box.x)).toBe(true);
    expect(Number.isFinite(box.width)).toBe(true);
  });
});

describe("CropBox responsive centering", () => {
  const originalWidth = window.innerWidth;
  const originalHeight = window.innerHeight;

  afterEach(() => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: originalWidth });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: originalHeight });
  });

  it("re-centers the crop brackets cleanly when resizing from mobile to desktop width", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });

    render(<CropBox webcamRef={createRef<Webcam | null>()} onCapture={vi.fn()} />);

    const brackets = screen.getByTestId("crop-box-brackets");
    const mobileLeft = parseFloat(brackets.style.left);
    const mobileWidth = parseFloat(brackets.style.width);
    expect(Math.abs((mobileLeft + mobileWidth / 2) - 390 / 2)).toBeLessThanOrEqual(1);

    act(() => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1440 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 900 });
      window.dispatchEvent(new Event("resize"));
    });

    const desktopLeft = parseFloat(brackets.style.left);
    const desktopWidth = parseFloat(brackets.style.width);
    const desktopTop = parseFloat(brackets.style.top);
    const desktopHeight = parseFloat(brackets.style.height);
    expect(Math.abs((desktopLeft + desktopWidth / 2) - 1440 / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs((desktopTop + desktopHeight / 2) - 900 / 2)).toBeLessThanOrEqual(1);
  });

  it("proportionally remaps a manually moved box on viewport resize instead of leaving it stranded", () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 400 });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });

    render(<CropBox webcamRef={createRef<Webcam | null>()} onCapture={vi.fn()} />);

    const moveTarget = screen.getByTestId("crop-box-move");
    fireEvent.pointerDown(moveTarget, { clientX: 200, clientY: 400, pointerId: 1 });
    fireEvent.pointerMove(moveTarget, { clientX: 240, clientY: 400, pointerId: 1 });
    fireEvent.pointerUp(moveTarget, { clientX: 240, clientY: 400, pointerId: 1 });

    const beforeLeft = parseFloat(screen.getByTestId("crop-box-brackets").style.left);
    const beforeRatio = beforeLeft / 400;

    act(() => {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: 1200 });
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
      window.dispatchEvent(new Event("resize"));
    });

    const afterLeft = parseFloat(screen.getByTestId("crop-box-brackets").style.left);
    expect(Math.abs(afterLeft / 1200 - beforeRatio)).toBeLessThan(0.02);
  });
});
