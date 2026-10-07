import { Badge, Button, Group, Text, ThemeIcon } from '@mantine/core';
import type { CSSProperties } from 'react';
import type { IncidentDTO } from '../api/wsTypes';
import { incidentIcon, incidentStatusRu, incidentTypeRu } from '../i18n/incidents';
import { severityColors } from '../theme';
import classes from './incidentFeed.module.css';

interface IncidentCardProps {
  incident: IncidentDTO;
  place: string;
  /** "5 мин назад" in simulation time. */
  age: string;
  /** Accept / close buttons: the role may handle this type and the view is LIVE. */
  actions: boolean;
  busy: boolean;
  onFocus: (inc: IncidentDTO) => void;
  onStatus: (inc: IncidentDTO, status: 'acknowledged' | 'resolved') => void;
}

export function IncidentCard({
  incident: inc,
  place,
  age,
  actions,
  busy,
  onFocus,
  onStatus,
}: IncidentCardProps) {
  const Icon = incidentIcon[inc.type];
  const color = severityColors[inc.severity];
  const cleared = inc.details.condition_active === false;
  return (
    <div
      className={classes.card}
      style={{ '--severity': color } as CSSProperties}
      data-alarm={(inc.severity === 'critical' && inc.status === 'new') || undefined}
      data-testid="incident-card"
      role="button"
      tabIndex={0}
      onClick={() => onFocus(inc)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onFocus(inc);
      }}
    >
      <Group gap={8} wrap="nowrap" align="flex-start">
        <ThemeIcon size="md" variant="light" color={color} radius="sm" mt={2}>
          <Icon size={16} />
        </ThemeIcon>
        <div style={{ minWidth: 0, flex: 1 }}>
          <Text size="sm" fw={500} lh={1.3} lineClamp={2} title={inc.title}>
            {inc.title}
          </Text>
          <Text size="xs" c="dimmed" truncate className={classes.meta}>
            {age} · {place}
          </Text>
          <Group gap={4} mt={4}>
            <Badge size="xs" variant="outline" color="gray">
              {incidentTypeRu[inc.type]}
            </Badge>
            {inc.status === 'acknowledged' && (
              <Badge size="xs" variant="light" color="blue">
                {incidentStatusRu.acknowledged}
              </Badge>
            )}
            {cleared && (
              <Badge size="xs" variant="light" color="green">
                Условие устранено
              </Badge>
            )}
          </Group>
        </div>
      </Group>
      {actions && (
        <Group gap={6} mt={6} justify="flex-end" onClick={(e) => e.stopPropagation()}>
          {inc.status === 'new' && (
            <Button
              size="compact-xs"
              variant="light"
              loading={busy}
              onClick={() => onStatus(inc, 'acknowledged')}
            >
              Принять
            </Button>
          )}
          <Button
            size="compact-xs"
            variant="subtle"
            color="gray"
            loading={busy}
            onClick={() => onStatus(inc, 'resolved')}
          >
            Закрыть
          </Button>
        </Group>
      )}
    </div>
  );
}
