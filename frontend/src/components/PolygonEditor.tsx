import { ActionIcon, Button, Group, NumberInput, ScrollArea, Stack, Text } from '@mantine/core';
import { IconArrowBackUp, IconTrash, IconX } from '@tabler/icons-react';
import { useEffect, useRef, type MouseEvent } from 'react';
import type { Point } from '../api/sceneTypes';

/** Gray context drawn under the edited shape (top view, metres). */
export interface MapContext {
  site: { width: number; height: number };
  outlines: Point[][];
  /** Outline the shape belongs to (building of a room, room of a sensor), drawn dashed. */
  highlight?: Point[] | null;
  /** Zoom the view to this outline instead of the whole site. */
  focus?: Point[] | null;
}

interface PolygonEditorProps {
  mode: 'polygon' | 'point';
  value: Point[];
  onChange: (value: Point[]) => void;
  context: MapContext;
  error?: string;
}

const SNAP = 0.5; // metres
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

function bounds(points: Point[]): [number, number, number, number] {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

const svgPoints = (points: Point[]) => points.map(([x, y]) => `${x},${-y}`).join(' ');

/**
 * Top-view SVG editor: a click adds a vertex (or moves the point), the list below edits
 * coordinates exactly. y goes up on the map, so SVG y is negated.
 */
export function PolygonEditor({ mode, value, onChange, context, error }: PolygonEditorProps) {
  const svg = useRef<SVGSVGElement>(null);
  // Latest points: clicks faster than re-renders must not overwrite each other.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const { width, height } = context.site;
  const [x0, y0, x1, y1] =
    context.focus && context.focus.length >= 3 ? bounds(context.focus) : [0, 0, width, height];
  const pad = Math.max(x1 - x0, y1 - y0) * 0.08 + 2;
  const viewBox = `${x0 - pad} ${-y1 - pad} ${x1 - x0 + 2 * pad} ${y1 - y0 + 2 * pad}`;
  const unit = (x1 - x0 + 2 * pad) / 400; // ~1 screen px at 400 px width

  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    const el = svg.current;
    const ctm = el?.getScreenCTM();
    if (!el || !ctm) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    const point: Point = [snap(p.x), snap(-p.y)];
    const next = mode === 'point' ? [point] : [...latest.current, point];
    latest.current = next;
    onChange(next);
  };

  const setCoord = (i: number, axis: 0 | 1, v: number) => {
    const next = value.map((p) => [...p] as Point);
    next[i][axis] = v;
    onChange(next);
  };

  return (
    <Stack gap="xs">
      <svg
        ref={svg}
        viewBox={viewBox}
        onClick={onClick}
        style={{
          width: '100%',
          aspectRatio: '3 / 2',
          background: '#141414',
          borderRadius: 6,
          border: `1px solid ${error ? 'var(--mantine-color-red-7)' : 'rgba(255,255,255,0.1)'}`,
          cursor: 'crosshair',
        }}
        preserveAspectRatio="xMidYMid meet"
      >
        <rect x={0} y={-height} width={width} height={height} fill="#1c2430" />
        {context.outlines.map((o, i) => (
          <polygon
            key={i}
            points={svgPoints(o)}
            fill="rgba(255,255,255,0.06)"
            stroke="#5c636a"
            strokeWidth={unit}
          />
        ))}
        {context.highlight && (
          <polygon
            points={svgPoints(context.highlight)}
            fill="none"
            stroke="#66d9e8"
            strokeWidth={unit * 1.5}
            strokeDasharray={`${unit * 6} ${unit * 4}`}
          />
        )}
        {mode === 'polygon' && value.length >= 2 && (
          <polygon
            points={svgPoints(value)}
            fill="rgba(34, 184, 207, 0.25)"
            stroke="#22b8cf"
            strokeWidth={unit * 2}
          />
        )}
        {value.map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={-y}
            r={unit * (mode === 'point' ? 6 : 4)}
            fill={i === value.length - 1 ? '#ffffff' : '#22b8cf'}
          />
        ))}
      </svg>
      <Group justify="space-between">
        <Text size="xs" c={error ? 'red' : 'dimmed'}>
          {error ??
            (mode === 'point'
              ? 'Клик по карте ставит точку'
              : `Клик добавляет вершину · точек: ${value.length} · шаг ${SNAP} м`)}
        </Text>
        {mode === 'polygon' && (
          <Group gap="xs">
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<IconArrowBackUp size={14} />}
              disabled={!value.length}
              onClick={() => onChange(value.slice(0, -1))}
            >
              Удалить последнюю
            </Button>
            <Button
              size="compact-xs"
              variant="subtle"
              color="red"
              leftSection={<IconTrash size={14} />}
              disabled={!value.length}
              onClick={() => onChange([])}
            >
              Очистить
            </Button>
          </Group>
        )}
      </Group>
      {value.length > 0 && (
        <ScrollArea.Autosize mah={160}>
          <Stack gap={4}>
            {value.map(([x, y], i) => (
              <Group key={i} gap="xs" wrap="nowrap">
                <Text size="xs" c="dimmed" w={20} ta="right">
                  {i + 1}
                </Text>
                <NumberInput
                  size="xs"
                  value={x}
                  step={SNAP}
                  decimalScale={2}
                  aria-label="x"
                  leftSection="x"
                  onChange={(v) => setCoord(i, 0, Number(v) || 0)}
                />
                <NumberInput
                  size="xs"
                  value={y}
                  step={SNAP}
                  decimalScale={2}
                  aria-label="y"
                  leftSection="y"
                  onChange={(v) => setCoord(i, 1, Number(v) || 0)}
                />
                {mode === 'polygon' && (
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label="Удалить точку"
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                  >
                    <IconX size={14} />
                  </ActionIcon>
                )}
              </Group>
            ))}
          </Stack>
        </ScrollArea.Autosize>
      )}
    </Stack>
  );
}
