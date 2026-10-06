import { Stack, Text } from '@mantine/core';
import { OUTDOOR_KEY } from '../api/wsTypes';
import { useSourceVersion } from '../store/source';

// Temporary live-data readout until the KPI panel (C-11) replaces it.
export function LiveSummary() {
  const { source } = useSourceVersion();
  let vehicles = 0;
  for (const _ of source.vehicleIds()) vehicles++;
  let people = 0;
  let outdoor = 0;
  for (const [key, ids] of source.presence()) {
    people += ids.length;
    if (key === OUTDOOR_KEY) outdoor += ids.length;
  }
  const incidents = [...source.openIncidents()].length;
  const time = source.now() ? new Date(source.now()).toLocaleTimeString('ru-RU') : '—';
  return (
    <Stack gap={4} data-testid="live-summary">
      <Text size="sm">Время: {time}</Text>
      <Text size="sm">Транспорт: {vehicles}</Text>
      <Text size="sm">
        Людей на территории: {people} (на улице {outdoor})
      </Text>
      <Text size="sm">Открытых инцидентов: {incidents}</Text>
      <Text size="sm">Событий в ленте: {source.recentEvents().length}</Text>
    </Stack>
  );
}
