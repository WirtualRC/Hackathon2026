import { Stack, Text, UnstyledButton } from '@mantine/core';
import { incidentTypeRu } from '../i18n/enums';
import { formatTime } from '../lib/format';
import { useSourceVersion } from '../store/source';
import { focusIncident } from '../scene/incidentFocus';
import { severityColors } from '../theme';

const RANK = { critical: 0, warning: 1, info: 2 } as const;

// Placeholder for the right panel until B-13 (IncidentFeed) replaces it.
export function OpenIncidentsPreview() {
  const { source } = useSourceVersion(1000);
  const list = [...source.openIncidents()].sort(
    (a, b) => RANK[a.severity] - RANK[b.severity] || b.started_at - a.started_at,
  );
  if (list.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        Открытых инцидентов нет
      </Text>
    );
  }
  return (
    <Stack gap={6}>
      {list.map((inc) => (
        <UnstyledButton
          key={inc.id}
          onClick={() => focusIncident(inc)}
          style={{
            borderLeft: `3px solid ${severityColors[inc.severity]}`,
            padding: '4px 8px',
            borderRadius: 4,
            background: 'rgba(255,255,255,0.03)',
          }}
        >
          <Text size="xs" c="dimmed">
            {formatTime(inc.started_at)} · {incidentTypeRu[inc.type]}
          </Text>
          <Text size="sm">{inc.title}</Text>
        </UnstyledButton>
      ))}
    </Stack>
  );
}
