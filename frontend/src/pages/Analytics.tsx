import {
  Center,
  Group,
  Loader,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Skeleton,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import {
  IconAlertTriangle,
  IconBolt,
  IconBuildingWarehouse,
  IconClockHour4,
  IconRoute,
  IconUsers,
} from '@tabler/icons-react';
import type { EChartsCoreOption } from 'echarts/core';
import { useEffect, useState, type ReactNode } from 'react';
import {
  useEnergy,
  useIncidentStats,
  useOccupancy,
  useStorage,
  useSummary,
  useVehicleUsage,
  type AnalyticsRange,
  type Bucket,
} from '../api/analytics';
import { useSceneQuery } from '../api/scene';
import type { BuildingType } from '../api/wsTypes';
import {
  energyOption,
  incidentHoursOption,
  incidentTypesOption,
  occupancyOption,
  storageOption,
  vehicleUsageOption,
} from '../charts/options';
import { CHART_THEME } from '../charts/theme';
import { incidentSeverityRu } from '../i18n/enums';
import { num } from '../lib/format';
import { useLiveStore } from '../store/live';
import { useSceneStore } from '../store/scene';
import { AnimatedNumber } from '../widgets/AnimatedNumber';
import { EChart } from '../widgets/EChart';
import { KpiTile } from '../widgets/KpiTile';

const PERIODS: { value: string; label: string; hours: number; bucket: Bucket }[] = [
  { value: '1', label: '1 час', hours: 1, bucket: '5m' },
  { value: '8', label: '8 часов', hours: 8, bucket: '15m' },
  { value: '24', label: '24 часа', hours: 24, bucket: '1h' },
];

const MINUTE = 60_000;
const RECALC_MS = 30_000;

/** Window ending at the current sim time (rounded to a minute), moved every 30 s. */
function useSimRange(hours: number, bucket: Bucket): AnalyticsRange | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const read = () => {
      const clock = useLiveStore.getState().clock;
      setNow(clock.ready ? Math.floor(clock.now() / MINUTE) * MINUTE : null);
    };
    read();
    const id = setInterval(read, RECALC_MS);
    // Until the first snapshot arrives there is no sim time: retry soon.
    const early = setInterval(() => {
      if (useLiveStore.getState().clock.ready) {
        read();
        clearInterval(early);
      }
    }, 500);
    return () => {
      clearInterval(id);
      clearInterval(early);
    };
  }, []);
  if (now === null) return null;
  return {
    from: new Date(now - hours * 3600_000).toISOString(),
    to: new Date(now).toISOString(),
    bucket,
  };
}

function ChartCard({
  title,
  hint,
  option,
  height = 280,
  loading,
  empty,
}: {
  title: string;
  hint?: string;
  option: EChartsCoreOption | null;
  height?: number;
  loading: boolean;
  empty: boolean;
}) {
  let body: ReactNode;
  if (loading && !option) body = <Skeleton h={height} radius="sm" />;
  else if (empty || !option)
    body = (
      <Center h={height}>
        <Text c="dimmed">Нет данных за выбранный период</Text>
      </Center>
    );
  else body = <EChart option={option} height={height} theme={CHART_THEME} />;
  return (
    <Paper p="md" radius="md" withBorder>
      <Group justify="space-between" mb="sm" wrap="nowrap">
        <Text fw={600} size="lg">
          {title}
        </Text>
        {hint && (
          <Text size="sm" c="dimmed">
            {hint}
          </Text>
        )}
      </Group>
      {body}
    </Paper>
  );
}

function SummaryTiles({ range }: { range: AnalyticsRange | null }) {
  const summary = useSummary(range);
  const incidents = useIncidentStats(range);
  const s = summary.data;
  if (!s) {
    return (
      <SimpleGrid cols={{ base: 2, md: 3, xl: 6 }}>
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} h={92} radius="sm" />
        ))}
      </SimpleGrid>
    );
  }
  const ack = incidents.data?.avg_ack_seconds;
  const severities = (['critical', 'warning', 'info'] as const)
    .map((k) => `${incidentSeverityRu[k].toLowerCase()}: ${s.incidents_by_severity[k] ?? 0}`)
    .join(' · ');
  return (
    <SimpleGrid cols={{ base: 2, md: 3, xl: 6 }}>
      <KpiTile
        title="Инциденты"
        icon={IconAlertTriangle}
        value={<AnimatedNumber value={s.incidents_total} />}
      >
        <Text size="xs" c="dimmed">
          {severities}
        </Text>
      </KpiTile>
      <KpiTile
        title="Время реакции"
        icon={IconClockHour4}
        value={ack != null ? <AnimatedNumber value={ack / 60} digits={1} /> : '—'}
        unit={ack != null ? 'мин' : undefined}
      >
        <Text size="xs" c="dimmed">
          в среднем до принятия в работу
        </Text>
      </KpiTile>
      <KpiTile
        title="Пробег транспорта"
        icon={IconRoute}
        value={<AnimatedNumber value={s.mileage_km} digits={1} />}
        unit="км"
      />
      <KpiTile
        title="Заполненность складов"
        icon={IconBuildingWarehouse}
        value={
          s.avg_storage_fill != null ? (
            <AnimatedNumber value={s.avg_storage_fill} digits={1} />
          ) : (
            '—'
          )
        }
        unit={s.avg_storage_fill != null ? '%' : undefined}
      >
        <Text size="xs" c="dimmed">
          в среднем за период
        </Text>
      </KpiTile>
      <KpiTile
        title="Энергия"
        icon={IconBolt}
        value={<AnimatedNumber value={s.energy_kwh} />}
        unit="кВт·ч"
      />
      <KpiTile
        title="Пик людей"
        icon={IconUsers}
        value={<AnimatedNumber value={s.peak_people_on_site} />}
        unit="чел."
      >
        <Text size="xs" c="dimmed">
          одновременно на территории
        </Text>
      </KpiTile>
    </SimpleGrid>
  );
}

export function AnalyticsPage() {
  useSceneQuery();
  const [period, setPeriod] = useState('1');
  const { hours, bucket } = PERIODS.find((p) => p.value === period) ?? PERIODS[0];
  const range = useSimRange(hours, bucket);

  const buildingsById = useSceneStore((s) => s.buildingsById);
  const typeOf = (id: number): BuildingType | undefined => buildingsById.get(id)?.type;

  const storage = useStorage(range);
  const vehicles = useVehicleUsage(range);
  const occupancy = useOccupancy(range);
  const energy = useEnergy(range);
  const incidents = useIncidentStats(range);

  const warehouses = (storage.data ?? []).filter(
    (s) => s.building_id !== null && typeOf(s.building_id) === 'warehouse',
  );
  const anyIncidents = (incidents.data?.total ?? 0) > 0;
  const energyTotal = energy.data
    ? Object.values(energy.data.total_kwh).reduce<number>((a, b) => a + (b ?? 0), 0)
    : null;

  return (
    <Stack gap="lg" maw={1800} mx="auto">
      <Group justify="space-between" align="flex-end">
        <div>
          <Title order={2}>Аналитика</Title>
          <Text c="dimmed" size="sm">
            {range
              ? `По времени симуляции, до ${new Date(range.to).toLocaleString('ru-RU', { day: '2-digit', month: 'long', hour: '2-digit', minute: '2-digit' })} · обновляется каждые 30 с`
              : 'Ожидание данных симуляции…'}
          </Text>
        </div>
        <Group gap="sm">
          {range && (storage.isFetching || vehicles.isFetching) && <Loader size="xs" />}
          <SegmentedControl value={period} onChange={setPeriod} data={PERIODS} size="md" />
        </Group>
      </Group>

      <SummaryTiles range={range} />

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="lg">
        <ChartCard
          title="Заполненность складов"
          option={warehouses.length ? storageOption(warehouses) : null}
          loading={storage.isPending}
          empty={!warehouses.length}
        />
        <ChartCard
          title="Люди по зданиям"
          hint="по типам зданий"
          option={occupancy.data ? occupancyOption(occupancy.data, typeOf) : null}
          loading={occupancy.isPending}
          empty={false}
        />
        <ChartCard
          title="Утилизация транспорта"
          hint="время по состояниям"
          option={vehicles.data ? vehicleUsageOption(vehicles.data) : null}
          height={Math.max(280, (vehicles.data?.length ?? 0) * 20 + 60)}
          loading={vehicles.isPending}
          empty={!vehicles.data?.length}
        />
        <ChartCard
          title="Энергопотребление"
          hint={energyTotal !== null ? `всего ${num(energyTotal, 0)} кВт·ч` : undefined}
          option={energy.data ? energyOption(energy.data.series, typeOf) : null}
          height={Math.max(280, (vehicles.data?.length ?? 0) * 20 + 60)}
          loading={energy.isPending}
          empty={!energy.data?.series.length}
        />
        <ChartCard
          title="Инциденты по типам"
          option={incidents.data && anyIncidents ? incidentTypesOption(incidents.data) : null}
          loading={incidents.isPending}
          empty={!anyIncidents}
        />
        <ChartCard
          title="Инциденты по часам суток"
          option={incidents.data && anyIncidents ? incidentHoursOption(incidents.data) : null}
          loading={incidents.isPending}
          empty={!anyIncidents}
        />
      </SimpleGrid>
    </Stack>
  );
}
