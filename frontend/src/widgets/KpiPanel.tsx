import { Badge, Group, Progress, Stack, Text } from '@mantine/core';
import {
  IconAlertTriangle,
  IconBolt,
  IconBuildingWarehouse,
  IconTruck,
  IconUsers,
  IconWifi,
} from '@tabler/icons-react';
import type { EChartsCoreOption } from 'echarts/core';
import type { SensorStatus, VehicleStatus } from '../api/wsTypes';
import { incidentSeverityRu, sensorStatusRu, vehicleStatusRu } from '../i18n/enums';
import { sparklineOption } from '../lib/sparkline';
import { useSceneStore } from '../store/scene';
import {
  incidentCounts,
  peopleCounts,
  powerSeries,
  sensorStatusCounts,
  storageFill,
  totalPowerKw,
  vehicleStatusCounts,
} from '../store/selectors';
import { useSourceVersion } from '../store/source';
import { useUiStore } from '../store/ui';
import { sensorStatusColors, severityColors } from '../theme';
import { AnimatedNumber } from './AnimatedNumber';
import { EChart } from './EChart';
import classes from './kpi.module.css';
import { KpiTile } from './KpiTile';

const VEHICLE_COLORS: Record<VehicleStatus, string> = {
  moving: '#40c057',
  idle: '#fab005',
  loading: '#339af0',
  offline: '#5c636a',
};

const POWER_WINDOW_MS = 10 * 60_000;

function donutOption(counts: Record<VehicleStatus, number>): EChartsCoreOption {
  return {
    animation: false,
    series: [
      {
        type: 'pie',
        radius: ['58%', '90%'],
        silent: true,
        label: { show: false },
        itemStyle: { borderColor: '#10141c', borderWidth: 2 },
        data: (Object.keys(counts) as VehicleStatus[]).map((k) => ({
          value: counts[k],
          name: vehicleStatusRu[k],
          itemStyle: { color: VEHICLE_COLORS[k] },
        })),
      },
    ],
  };
}

/**
 * Left-panel KPIs computed on the client from the active DataSource, so they work in
 * LIVE and in history. Re-renders at most once per second.
 */
export function KpiPanel() {
  const { source } = useSourceVersion(1000);
  const buildings = useSceneStore((s) => s.buildings);
  const sensors = useSceneStore((s) => s.sensors);
  const sensorsByBuilding = useSceneStore((s) => s.sensorsByBuilding);
  const vehicles = useSceneStore((s) => s.vehicles);

  const people = peopleCounts(source);
  const vstat = vehicleStatusCounts(
    source,
    vehicles.map((v) => v.id),
  );
  const storage = storageFill(source, { buildings, sensorsByBuilding });
  const inc = incidentCounts(source);
  const power = totalPowerKw(source, { sensors });
  const series = powerSeries(source, { sensors }, POWER_WINDOW_MS, 10_000);
  const sstat = sensorStatusCounts(source, { sensors });

  return (
    <div className={classes.tiles} data-testid="kpi-panel">
      <KpiTile
        title="На территории"
        icon={IconUsers}
        value={<AnimatedNumber value={people.total} />}
        unit="чел."
      >
        <Text className={classes.sub}>
          в зданиях {people.inBuildings} · на улице {people.outdoor}
        </Text>
      </KpiTile>

      <KpiTile title="Транспорт" icon={IconTruck}>
        <Group gap="sm" wrap="nowrap" align="center">
          <div style={{ width: 84, flex: 'none' }}>
            <EChart option={donutOption(vstat)} height={84} />
          </div>
          <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
            {(Object.keys(vstat) as VehicleStatus[]).map((k) => (
              <Group key={k} justify="space-between" gap={6} wrap="nowrap">
                <Group gap={6} wrap="nowrap">
                  <span
                    style={{ width: 8, height: 8, borderRadius: 2, background: VEHICLE_COLORS[k] }}
                  />
                  <Text size="xs">{vehicleStatusRu[k]}</Text>
                </Group>
                <Text size="xs" fw={600}>
                  {vstat[k]}
                </Text>
              </Group>
            ))}
          </Stack>
        </Group>
      </KpiTile>

      <KpiTile
        title="Склады"
        icon={IconBuildingWarehouse}
        value={storage.average === null ? '—' : <AnimatedNumber value={storage.average} />}
        unit={storage.average === null ? undefined : '%'}
      >
        <Stack gap={4} mt={4}>
          {storage.warehouses.map((w) => (
            <div
              key={w.building.id}
              className={classes.warehouse}
              onClick={() =>
                useUiStore.getState().focusObject({ kind: 'building', id: w.building.id })
              }
              title="Показать на карте"
            >
              <Group justify="space-between" gap={6}>
                <Text size="xs" truncate>
                  {w.building.code} · {w.building.name}
                </Text>
                <Text size="xs" fw={600}>
                  {w.fill === null ? '—' : `${Math.round(w.fill)} %`}
                </Text>
              </Group>
              <Progress
                value={w.fill ?? 0}
                size="sm"
                color={
                  w.status === 'alarm'
                    ? 'red'
                    : w.status === 'warning' || (w.fill ?? 0) > 85
                      ? 'yellow'
                      : 'cyan'
                }
              />
            </div>
          ))}
        </Stack>
      </KpiTile>

      <KpiTile
        title="Инциденты"
        icon={IconAlertTriangle}
        value={<AnimatedNumber value={inc.total} />}
        unit="открыто"
      >
        <Group gap={4} mt={2}>
          {(['critical', 'warning', 'info'] as const).map((sev) => (
            <Badge key={sev} size="sm" variant="light" color={severityColors[sev]}>
              {incidentSeverityRu[sev]}: {inc[sev]}
            </Badge>
          ))}
        </Group>
        {inc.unacknowledged > 0 && (
          <Text className={classes.sub} mt={4}>
            не принято в работу: {inc.unacknowledged}
          </Text>
        )}
      </KpiTile>

      <KpiTile title="Мощность" icon={IconBolt} value={<AnimatedNumber value={power} />} unit="кВт">
        {series.length > 1 && (
          <EChart option={sparklineOption(series, '#fcc419', { unit: ' кВт' })} height={44} />
        )}
      </KpiTile>

      <KpiTile
        title="Датчики"
        icon={IconWifi}
        value={<AnimatedNumber value={sensors.length} />}
        unit="шт."
      >
        <Group gap={4} mt={2}>
          {(['ok', 'warning', 'alarm', 'offline'] as SensorStatus[]).map((st) => (
            <Badge key={st} size="sm" variant="light" color={sensorStatusColors[st]}>
              {sensorStatusRu[st]}: {sstat[st]}
            </Badge>
          ))}
        </Group>
      </KpiTile>
    </div>
  );
}
