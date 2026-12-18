import {NativeModules} from 'react-native';

export type DeviceNetworkType = 'wifi' | 'cellular' | 'ethernet' | 'offline';

const NETWORK_TYPES: readonly DeviceNetworkType[] = ['wifi', 'cellular', 'ethernet', 'offline'];

export type DeviceSnapshot = Readonly<{
  freeStorageBytes: number;
  totalStorageBytes: number;
  freeMemoryBytes: number;
  totalMemoryBytes: number;
  wifiConnected: boolean;
  /** Android sees a validated internet connection; absent on older builds. */
  online?: boolean;
  /** Active network transport type; absent on older builds. */
  networkType?: DeviceNetworkType;
  batteryPercent: number;
  /** True when plugged in and charging or full; absent on older builds. */
  batteryCharging?: boolean;
  /** Battery temperature in degrees Celsius; absent on older builds. */
  batteryTempC?: number;
  /** Logical CPU core count; absent on older builds. */
  cpuCores?: number;
  /** Normalized CPU ABI (e.g. arm64); absent on older builds. */
  cpuArch?: string;
  /** Linux kernel release string; absent on older builds. */
  kernelVersion?: string;
  /** Seconds since device boot; absent on older builds. */
  uptimeSeconds?: number;
  /** Device hardware model name; absent on older builds. */
  deviceModel?: string;
  /** Android release version string; absent on older builds. */
  androidVersion?: string;
  capturedAtMs: number;
}>;

type NativeDeviceModule = Readonly<{
  getDeviceSnapshot: () => Promise<unknown>;
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function safeNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function isOptionalString(value: unknown): boolean {
  return value === undefined || typeof value === 'string';
}
function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}
function isOptionalNetworkType(value: unknown): boolean {
  return value === undefined || (typeof value === 'string' && (NETWORK_TYPES as readonly string[]).includes(value));
}
function isOptionalBatteryTemp(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isFinite(value) && value >= -40 && value <= 150);
}
function isOptionalPositiveInt(value: unknown): boolean {
  return value === undefined || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0);
}
function isOptionalNonNegativeInt(value: unknown): boolean {
  return value === undefined || safeNonNegative(value);
}

function isDeviceSnapshot(value: unknown): value is DeviceSnapshot {
  return (
    isRecord(value) &&
    safeNonNegative(value.freeStorageBytes) &&
    safeNonNegative(value.totalStorageBytes) &&
    safeNonNegative(value.freeMemoryBytes) &&
    safeNonNegative(value.totalMemoryBytes) &&
    typeof value.wifiConnected === 'boolean' &&
    isOptionalBoolean(value.online) &&
    isOptionalNetworkType(value.networkType) &&
    typeof value.batteryPercent === 'number' &&
    Number.isFinite(value.batteryPercent) &&
    value.batteryPercent >= 0 &&
    value.batteryPercent <= 100 &&
    isOptionalBoolean(value.batteryCharging) &&
    isOptionalBatteryTemp(value.batteryTempC) &&
    isOptionalPositiveInt(value.cpuCores) &&
    isOptionalString(value.cpuArch) &&
    isOptionalString(value.kernelVersion) &&
    isOptionalNonNegativeInt(value.uptimeSeconds) &&
    isOptionalString(value.deviceModel) &&
    isOptionalString(value.androidVersion) &&
    safeNonNegative(value.capturedAtMs)
  );
}

export async function readDeviceSnapshot(): Promise<DeviceSnapshot | null> {
  const module = NativeModules.HorusDevice as NativeDeviceModule | undefined;
  if (module === undefined) return null;
  try {
    const response = await module.getDeviceSnapshot();
    return isDeviceSnapshot(response) ? response : null;
  } catch {
    return null;
  }
}
