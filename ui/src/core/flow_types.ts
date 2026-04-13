// Copyright (C) 2024 The Android Open Source Project
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//      http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import {time, duration} from '../base/time';
import {SliceSqlId} from '../components/sql_utils/core_types';

export interface Flow {
  id: number;

  begin: FlowPoint;
  end: FlowPoint;
  dur: duration;

  // Whether this flow connects a slice with its descendant.
  flowToDescendant: boolean;

  category?: string;
  name?: string;

  /** From flow arg_set when present (e.g. JSON `args.dependency_kind`). */
  dependencyKind?: string;
}

/** HSL stroke in the flow overlay (`hsl(hue, saturation%, lightness%)`). */
export interface FlowDependencyArrowColor {
  readonly hue: number;
  /** 0–100, second argument to `hsl()`. */
  readonly saturation: number;
}

function resolvedDependencyKind(flow: Flow): string | undefined {
  return (
    normalizeDependencyKind(flow.dependencyKind) ??
    dependencyKindFromFlowName(flow.name)
  );
}

/**
 * Maps `dependency_kind` / `depend_*` flow names to HSL for the arrow stroke.
 * AddrSync uses a cool, saturated red; OtherSync uses yellow-green so it does
 * not sit next to red on the color wheel (avoids red vs orange-brown confusion).
 */
export function flowDependencyArrowHsl(flow: Flow): FlowDependencyArrowColor {
  const kind = resolvedDependencyKind(flow);
  switch (kind) {
    case 'DataSync':
      return {hue: 122, saturation: 52};
    case 'AddrSync':
      return {hue: 356, saturation: 72};
    case 'MsgSync':
      return {hue: 238, saturation: 55};
    case 'OtherSync':
      return {hue: 82, saturation: 48};
    default:
      return {hue: 10, saturation: 50};
  }
}

function normalizeDependencyKind(
  raw: string | undefined,
): string | undefined {
  if (!raw) {
    return undefined;
  }
  const t = raw.trim();
  return t.length > 0 ? t : undefined;
}

/** Parses e.g. `depend_DataSync` from Chrome-style JSON flow `name`. */
export function dependencyKindFromFlowName(
  name: string | undefined,
): string | undefined {
  if (!name) {
    return undefined;
  }
  const m = /^depend_(.+)$/.exec(name.trim());
  return m ? m[1] : undefined;
}

export interface FlowPoint {
  trackId: number;
  trackUri?: string;

  sliceName: string;
  sliceCategory: string;
  sliceId: SliceSqlId;
  sliceStartTs: time;
  sliceEndTs: time;
  // Thread and process info. Only set in sliceSelected not in areaSelected as
  // the latter doesn't display per-flow info and it'd be a waste to join
  // additional tables for undisplayed info in that case. Nothing precludes
  // adding this in a future iteration however.
  threadName: string;
  processName: string;

  depth: number;

  // TODO(altimin): Ideally we should have a generic mechanism for allowing to
  // customise the name here, but for now we are hardcording a few
  // Chrome-specific bits in the query here.
  sliceChromeCustomName?: string;
}

export type FlowDirection = 'Forward' | 'Backward';

export const ALL_CATEGORIES = '_all_';

export function getFlowCategories(flow: Flow): string[] {
  const categories: string[] = [];
  // v1 flows have their own categories
  if (flow.category) {
    categories.push(...flow.category.split(','));
    return categories;
  }
  const beginCats = flow.begin.sliceCategory.split(',');
  const endCats = flow.end.sliceCategory.split(',');
  categories.push(...new Set([...beginCats, ...endCats]));
  return categories;
}
