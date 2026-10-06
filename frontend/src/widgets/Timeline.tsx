import { ActionIcon, Button, Group, Loader, SegmentedControl, Text, Tooltip } from '@mantine/core';
import { IconPlayerPauseFilled, IconPlayerPlayFilled } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { IncidentDTO } from '../api/wsTypes';
import { fetchIncidentsInRange } from '../api/history';
import { formatTime } from '../lib/format';
import { focusIncident } from '../scene/incidentFocus';
import { useLiveStore } from '../store/live';
import {
  getReplayCursor,
  openReplayAt,
  REPLAY_SPEEDS,
  type ReplaySpeed,
  useReplayStore,
} from '../store/replay';
import { severityColors } from '../theme';
import classes from './timeline.module.css';

const RANGES = {
  '30m': { label: '30 мин', ms: 30 * 60_000, tick: 5 * 60_000 },
  '2h': { label: '2 ч', ms: 2 * 3600_000, tick: 15 * 60_000 },
  '8h': { label: '8 ч', ms: 8 * 3600_000, tick: 3600_000 },
} as const;
type RangeKey = keyof typeof RANGES;

const liveNow = () => useLiveStore.getState().clock.now();
const HHMM = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

/** Re-renders once a second with the current live time (track scale and marks). */
function useLiveSecond(): number {
  const [now, setNow] = useState(liveNow);
  useEffect(() => {
    const id = setInterval(() => setNow(liveNow()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function useIncidentMarks(from: number, to: number) {
  // Round to the minute so the query key changes once a minute, not every render.
  const minute = Math.floor(to / 60_000);
  return useQuery({
    queryKey: ['timeline-incidents', Math.floor(from / 60_000), minute],
    queryFn: () => fetchIncidentsInRange(from, to),
    enabled: to > 0,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
}

/**
 * History timeline: scale over the last 30 min / 2 h / 8 h of sim time with incident marks.
 * Click or drag to open history at that moment; ▶/⏸, speed, and "LIVE" to return.
 */
export function Timeline() {
  const [range, setRange] = useState<RangeKey>('2h');
  const { ms: span, tick } = RANGES[range];
  const now = useLiveSecond();
  const from = now - span;
  const active = useReplayStore((s) => s.active);
  const playing = useReplayStore((s) => s.playing);
  const speed = useReplayStore((s) => s.speed);
  const loading = useReplayStore((s) => s.loading);
  const error = useReplayStore((s) => s.error);
  const marks = useIncidentMarks(from, now).data ?? [];

  const track = useRef<HTMLDivElement>(null);
  const cursorEl = useRef<HTMLDivElement>(null);
  const timeEl = useRef<HTMLSpanElement>(null);
  const dragging = useRef(false);
  const [hover, setHover] = useState<{ x: number; ts: number } | null>(null);

  // Cursor follows the replay clock every frame without re-rendering.
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const el = cursorEl.current;
      if (!el) return;
      const t = getReplayCursor();
      const n = liveNow();
      const k = (t - (n - span)) / span;
      el.style.left = `${Math.min(1, Math.max(0, k)) * 100}%`;
      if (timeEl.current && useReplayStore.getState().active) {
        timeEl.current.textContent = formatTime(t);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [span]);

  const tsAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    const k = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return { ts: liveNow() - span + k * span, x: k };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const { ts, x } = tsAt(e.clientX);
    if (x > 0.995) {
      useReplayStore.getState().close();
      return;
    }
    dragging.current = true;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    openReplayAt(ts);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = tsAt(e.clientX);
    setHover(p);
    if (dragging.current) useReplayStore.getState().seek(p.ts);
  };
  const onPointerUp = () => {
    dragging.current = false;
  };

  const ticks: number[] = [];
  // Leave room for the "сейчас" label at the right edge.
  for (let t = Math.ceil(from / tick) * tick; t <= now - span * 0.05; t += tick) ticks.push(t);
  const pos = (ts: number) => `${((ts - from) / span) * 100}%`;

  return (
    <div className={classes.timeline} data-testid="timeline">
      <Group gap={8} wrap="nowrap" className={classes.controls}>
        <Button
          size="compact-xs"
          color="green"
          variant={active ? 'filled' : 'light'}
          onClick={() => useReplayStore.getState().close()}
          disabled={!active}
        >
          LIVE
        </Button>
        <Tooltip label={playing ? 'Пауза' : 'Воспроизвести'}>
          <ActionIcon
            size="sm"
            variant="light"
            disabled={!active}
            onClick={() => useReplayStore.getState().togglePlay()}
            aria-label={playing ? 'Пауза' : 'Воспроизвести'}
          >
            {playing ? <IconPlayerPauseFilled size={14} /> : <IconPlayerPlayFilled size={14} />}
          </ActionIcon>
        </Tooltip>
        <SegmentedControl
          size="xs"
          disabled={!active}
          value={String(speed)}
          onChange={(v) => useReplayStore.getState().setSpeed(Number(v) as ReplaySpeed)}
          data={REPLAY_SPEEDS.map((s) => ({ value: String(s), label: `×${s}` }))}
        />
        {active ? (
          <Text size="sm" fw={700} c="yellow.4" className={classes.time}>
            История: <span ref={timeEl} />
          </Text>
        ) : (
          <Text size="xs" c="dimmed" truncate>
            Нажмите на шкалу, чтобы посмотреть, что происходило
          </Text>
        )}
        {loading && <Loader size={14} color="yellow" />}
        {error && (
          <Text size="xs" c="red.4" truncate>
            Ошибка загрузки истории: {error}
          </Text>
        )}
        <SegmentedControl
          ml="auto"
          size="xs"
          value={range}
          onChange={(v) => setRange(v as RangeKey)}
          data={(Object.keys(RANGES) as RangeKey[]).map((k) => ({
            value: k,
            label: RANGES[k].label,
          }))}
        />
      </Group>
      <div
        ref={track}
        className={classes.track}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <div key={t} className={classes.tick} style={{ left: pos(t) }}>
            <span>{HHMM.format(new Date(t))}</span>
          </div>
        ))}
        {marks
          .filter((m: IncidentDTO) => m.started_at >= from)
          .map((m: IncidentDTO) => (
            <Tooltip key={m.id} label={`${formatTime(m.started_at)} · ${m.title}`} withinPortal>
              <div
                className={classes.mark}
                style={{ left: pos(m.started_at), background: severityColors[m.severity] }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  openReplayAt(m.started_at - 10_000);
                  focusIncident(m);
                }}
              />
            </Tooltip>
          ))}
        <div className={classes.now}>сейчас</div>
        {hover && (
          <div className={classes.hover} style={{ left: `${hover.x * 100}%` }}>
            <span>{formatTime(hover.ts)}</span>
          </div>
        )}
        <div
          ref={cursorEl}
          className={classes.cursor}
          style={{ display: active ? 'block' : 'none' }}
        />
      </div>
    </div>
  );
}
