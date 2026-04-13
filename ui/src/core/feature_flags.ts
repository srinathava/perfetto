// Copyright (C) 2021 The Android Open Source Project
//
// Licensed under the Apache License, Version 2.0 (the "License");
// You may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

// This file should not import anything else. Since the flags will be used from
// ~everywhere and the are "statically" initialized (i.e. files construct Flags
// at import time) if this file starts importing anything we will quickly run
// into issues with initialization order which will be a pain.
import {z} from 'zod';
import {
  Flag,
  FlagSettings,
  NumberFlag,
  NumberFlagSettings,
  OverrideState,
} from '../public/feature_flag';
import {LocalStorage} from './local_storage';
import {Storage} from './storage';

const FLAGS_STORAGE_SCHEMA_V2 = 'v2' as const;

// Stored state for boolean flags.
interface BooleanFlagOverrides {
  [id: string]: OverrideState;
}

interface NumberFlagOverrides {
  [id: string]: number;
}

function clampToRange(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

class Flags {
  private store: Storage;
  private flags: Map<string, FlagImpl>;
  private numberFlags: Map<string, NumberFlagImpl>;
  private booleanOverrides: BooleanFlagOverrides;
  private numberOverrides: NumberFlagOverrides;

  constructor(store: Storage) {
    this.store = store;
    this.flags = new Map();
    this.numberFlags = new Map();
    this.booleanOverrides = {};
    this.numberOverrides = {};
    this.load();
  }

  register(settings: FlagSettings): Flag {
    const id = settings.id;
    if (this.flags.has(id) || this.numberFlags.has(id)) {
      throw new Error(`Flag with id "${id}" is already registered.`);
    }

    const saved = this.booleanOverrides[id];
    const state = saved === undefined ? OverrideState.DEFAULT : saved;
    const flag = new FlagImpl(this, state, settings);
    this.flags.set(id, flag);
    return flag;
  }

  registerNumber(settings: NumberFlagSettings): NumberFlag {
    const id = settings.id;
    if (this.flags.has(id) || this.numberFlags.has(id)) {
      throw new Error(`Flag with id "${id}" is already registered.`);
    }
    if (settings.minValue > settings.maxValue) {
      throw new Error(
        `Number flag "${id}": minValue must be <= maxValue.`,
      );
    }
    const def = clampToRange(
      settings.defaultValue,
      settings.minValue,
      settings.maxValue,
    );
    const savedRaw = this.numberOverrides[id];
    const flag = new NumberFlagImpl(
      this,
      settings,
      def,
      savedRaw,
    );
    this.numberFlags.set(id, flag);
    return flag;
  }

  allFlags(): Flag[] {
    const includeDevFlags = ['127.0.0.1', '::1', 'localhost'].includes(
      window.location.hostname,
    );

    let flags = [...this.flags.values()];
    flags = flags.filter((flag) => includeDevFlags || !flag.devOnly);
    flags.sort((a, b) => a.name.localeCompare(b.name));
    return flags;
  }

  allNumberFlags(): NumberFlag[] {
    const includeDevFlags = ['127.0.0.1', '::1', 'localhost'].includes(
      window.location.hostname,
    );

    let flags = [...this.numberFlags.values()];
    flags = flags.filter((flag) => includeDevFlags || !flag.devOnly);
    flags.sort((a, b) => a.name.localeCompare(b.name));
    return flags;
  }

  resetAll() {
    for (const flag of this.flags.values()) {
      flag.state = OverrideState.DEFAULT;
    }
    for (const flag of this.numberFlags.values()) {
      flag.resetInternal();
    }
    this.save();
  }

  load(): void {
    const o = this.store.load();

    const v2Schema = z.object({
      schema: z.literal(FLAGS_STORAGE_SCHEMA_V2),
      boolean: z.record(
        z.string(),
        z.union([
          z.literal(OverrideState.TRUE),
          z.literal(OverrideState.FALSE),
        ]),
      ),
      number: z.record(z.string(), z.number()),
    });

    const v2 = v2Schema.safeParse(o);
    if (v2.success) {
      this.booleanOverrides = v2.data.boolean;
      this.numberOverrides = v2.data.number;
      return;
    }

    const legacySchema = z.record(
      z.string(),
      z.union([
        z.literal(OverrideState.TRUE),
        z.literal(OverrideState.FALSE),
      ]),
    );
    const legacy = legacySchema.safeParse(o);
    if (legacy.success) {
      this.booleanOverrides = legacy.data;
      this.numberOverrides = {};
    }
  }

  save(): void {
    const booleanPart: BooleanFlagOverrides = {};
    for (const flag of this.flags.values()) {
      if (flag.isOverridden()) {
        booleanPart[flag.id] = flag.state;
      }
    }

    const numberPart: NumberFlagOverrides = {};
    for (const flag of this.numberFlags.values()) {
      if (flag.isOverridden()) {
        numberPart[flag.id] = flag.get();
      }
    }

    this.booleanOverrides = booleanPart;
    this.numberOverrides = numberPart;

    this.store.save({
      schema: FLAGS_STORAGE_SCHEMA_V2,
      boolean: booleanPart,
      number: numberPart,
    });
  }
}

class FlagImpl implements Flag {
  registry: Flags;
  state: OverrideState;

  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly defaultValue: boolean;
  readonly devOnly: boolean;

  constructor(registry: Flags, state: OverrideState, settings: FlagSettings) {
    this.registry = registry;
    this.id = settings.id;
    this.state = state;
    this.description = settings.description;
    this.defaultValue = settings.defaultValue;
    this.name = settings.name ?? settings.id;
    this.devOnly = settings.devOnly || false;
  }

  get(): boolean {
    switch (this.state) {
      case OverrideState.TRUE:
        return true;
      case OverrideState.FALSE:
        return false;
      case OverrideState.DEFAULT:
      default:
        return this.defaultValue;
    }
  }

  set(value: boolean): void {
    const next = value ? OverrideState.TRUE : OverrideState.FALSE;
    if (this.state === next) {
      return;
    }
    this.state = next;
    this.registry.save();
  }

  overriddenState(): OverrideState {
    return this.state;
  }

  reset() {
    this.state = OverrideState.DEFAULT;
    this.registry.save();
  }

  isOverridden(): boolean {
    return this.state !== OverrideState.DEFAULT;
  }
}

class NumberFlagImpl implements NumberFlag {
  registry: Flags;
  private readonly clampedDefault: number;
  private overridden: boolean;
  private value: number;

  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly defaultValue: number;
  readonly minValue: number;
  readonly maxValue: number;
  readonly devOnly: boolean;

  constructor(
    registry: Flags,
    settings: NumberFlagSettings,
    clampedDefault: number,
    savedOverride: number | undefined,
  ) {
    this.registry = registry;
    this.clampedDefault = clampedDefault;
    this.id = settings.id;
    this.description = settings.description;
    this.name = settings.name ?? settings.id;
    this.defaultValue = clampedDefault;
    this.minValue = settings.minValue;
    this.maxValue = settings.maxValue;
    this.devOnly = settings.devOnly || false;

    if (savedOverride !== undefined && Number.isFinite(savedOverride)) {
      this.overridden = true;
      this.value = clampToRange(
        savedOverride,
        settings.minValue,
        settings.maxValue,
      );
    } else {
      this.overridden = false;
      this.value = clampedDefault;
    }
  }

  get(): number {
    return this.overridden ? this.value : this.clampedDefault;
  }

  set(value: number): void {
    if (!Number.isFinite(value)) {
      return;
    }
    const next = clampToRange(value, this.minValue, this.maxValue);
    if (this.overridden && next === this.value) {
      return;
    }
    this.overridden = true;
    this.value = next;
    this.registry.save();
  }

  reset(): void {
    if (!this.overridden) {
      return;
    }
    this.resetInternal();
    this.registry.save();
  }

  resetInternal(): void {
    this.overridden = false;
    this.value = this.clampedDefault;
  }

  isOverridden(): boolean {
    return this.overridden;
  }
}

export const FlagsForTesting = Flags;
export const featureFlags = new Flags(new LocalStorage('perfettoFeatureFlags'));
