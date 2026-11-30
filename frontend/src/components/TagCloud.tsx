import CloudLayout, { type PlacedSprite } from "d3-cloud";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Tag } from "../types";

const fallbackWidth = 480;

function fontSizeFor(weight: number, width: number, count: number): number {
  const widthScale = Math.min(1, width / 480);
  const countScale = Math.min(1.8, Math.max(1, Math.sqrt(36 / Math.max(count, 1))));
  return Math.max(8, (11 + weight * 11) * widthScale * countScale);
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function insideCircle(word: PlacedSprite<Tag>, radius: number): boolean {
  const corners = [
    [word.x + word.x0, word.y + word.y0],
    [word.x + word.x1, word.y + word.y0],
    [word.x + word.x0, word.y + word.y1],
    [word.x + word.x1, word.y + word.y1],
  ];
  return corners.every(([x, y]) => Math.hypot(x, y) <= radius);
}

function layoutCloud(
  tags: Tag[],
  maxTag: number,
  layoutWidth: number,
  font: string,
  fontScale: number,
): Array<PlacedSprite<Tag>> {
  const layout = new CloudLayout()
    .size([layoutWidth, layoutWidth])
    .overflow(false)
    .random(seededRandom(1))
    .canvas(() => document.createElement("canvas"));
  const placed: Array<PlacedSprite<Tag>> = [];
  const sized = tags
    .map((tag) => ({
      tag,
      size: fontSizeFor(Math.sqrt(tag.count / maxTag), layoutWidth, tags.length) * fontScale,
    }))
    .sort((a, b) => b.size - a.size);

  for (const [index, item] of sized.entries()) {
    const sprite = layout.getSprite(`#${item.tag.name}`, {
      size: item.size,
      font,
      padding: 4,
      rotate: 0,
      datum: item.tag,
    });
    if (!sprite) continue;
    const angle = (index + 1) * 2.399963;
    const seed = layoutWidth * 0.3 * Math.sqrt((index + 1) / sized.length);
    const word = layout.place(sprite, {
      x: index === 0 ? 0 : Math.round(Math.cos(angle) * seed),
      y: index === 0 ? 0 : Math.round(Math.sin(angle) * seed),
    });
    if (word) placed.push(word);
  }
  return placed;
}

function supportsCanvas(): boolean {
  return typeof CanvasRenderingContext2D !== "undefined";
}

function TagButton({
  tag,
  maxTag,
  width,
  count,
  onTag,
}: {
  tag: Tag;
  maxTag: number;
  width: number;
  count: number;
  onTag: (name: string) => void;
}) {
  const weight = Math.sqrt(tag.count / maxTag);
  return (
    <button
      type="button"
      className="tag-cloud-item"
      style={{
        fontSize: `${fontSizeFor(weight, width, count)}px`,
        opacity: 0.6 + weight * 0.4,
      }}
      title={`#${tag.name} · ${tag.count} 条`}
      onClick={() => onTag(tag.name)}
    >
      #{tag.name}
    </button>
  );
}

export function TagCloud({
  tags,
  maxTag,
  onTag,
}: {
  tags: Tag[];
  maxTag: number;
  onTag: (name: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [words, setWords] = useState<Array<PlacedSprite<Tag>>>([]);
  const [failed, setFailed] = useState(false);
  const signature = tags.map((tag) => `${tag.id}:${tag.name}:${tag.count}`).join("|");

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => setWidth(Math.round(element.clientWidth));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = container.current;
    if (!element || !supportsCanvas()) return;
    const layoutWidth = width || element.clientWidth || fallbackWidth;
    const font = getComputedStyle(element).fontFamily || "serif";

    try {
      let placed: Array<PlacedSprite<Tag>> = [];
      for (let attempt = 0; attempt < 12; attempt++) {
        const fontScale = 1 - attempt * 0.03;
        placed = layoutCloud(tags, maxTag, layoutWidth, font, fontScale);
        const radius = layoutWidth / 2 - 2;
        if (placed.length === tags.length && placed.every((word) => insideCircle(word, radius))) break;
      }
      setWords(placed);
    } catch {
      setFailed(true);
    }
  }, [signature, width, maxTag, tags.length]);

  const layoutWidth = width || fallbackWidth;

  if (!supportsCanvas() || failed) {
    return (
      <div className="tag-cloud is-static" ref={container}>
        {tags.map((tag) => (
          <TagButton
            key={tag.id}
            tag={tag}
            maxTag={maxTag}
            width={layoutWidth}
            count={tags.length}
            onTag={onTag}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="tag-cloud" ref={container}>
      {words.map((word) => {
        const weight = Math.sqrt(word.datum.count / maxTag);
        return (
          <button
            type="button"
            className="tag-cloud-item"
            key={word.datum.id}
            style={{
              fontSize: `${word.size}px`,
              opacity: 0.6 + weight * 0.4,
              left: `${layoutWidth / 2 + word.x}px`,
              top: `${layoutWidth / 2 + word.y}px`,
            }}
            title={`#${word.datum.name} · ${word.datum.count} 条`}
            onClick={() => onTag(word.datum.name)}
          >
            #{word.datum.name}
          </button>
        );
      })}
    </div>
  );
}
