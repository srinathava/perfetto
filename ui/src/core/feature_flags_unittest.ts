// Copyright (C) 2021 The Android Open Source Project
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

import {FlagsForTesting as Flags} from '../core/feature_flags';
import {Storage} from './storage';

class TestFlagStore implements Storage {
  o: Record<string, unknown> = {};

  load(): Record<string, unknown> {
    return this.o;
  }

  save(o: Record<string, unknown>): void {
    this.o = o;
  }
}

test('create flag', () => {
  const flags = new Flags(new TestFlagStore());
  const myFlag = flags.register({
    id: 'myFlag',
    defaultValue: false,
    description: '',
  });
  expect(myFlag.get()).toEqual(false);
  expect(myFlag.isOverridden()).toEqual(false);
});

test('registering the same flag twice is an error', () => {
  const flags = new Flags(new TestFlagStore());
  flags.register({
    id: 'foo',
    defaultValue: false,
    description: '',
  });
  expect(() =>
    flags.register({
      id: 'foo',
      defaultValue: false,
      description: '',
    }),
  ).toThrow('Flag with id "foo" is already registered.');
});

test('can override', () => {
  const flags = new Flags(new TestFlagStore());
  const foo = flags.register({
    id: 'foo',
    defaultValue: false,
    description: '',
  });
  foo.set(true);
  expect(foo.isOverridden()).toEqual(true);
  expect(foo.get()).toEqual(true);
});

test('overrides are persisted', () => {
  const store = new TestFlagStore();
  const flagsA = new Flags(store);
  const fooA = flagsA.register({
    id: 'foo',
    defaultValue: true,
    description: 'some description',
  });

  fooA.set(true);

  const flagsB = new Flags(store);
  const fooB = flagsB.register({
    id: 'foo',
    defaultValue: false,
    description: 'a new description',
  });

  expect(fooB.get()).toEqual(true);
  expect(fooB.isOverridden()).toEqual(true);
});

test('flags can be reset', () => {
  const flags = new Flags(new TestFlagStore());
  const foo = flags.register({
    id: 'foo',
    defaultValue: false,
    description: 'some description',
  });

  foo.set(false);
  foo.reset();
  expect(foo.get()).toEqual(false);
  expect(foo.isOverridden()).toEqual(false);
});

test('corrupt store is ignored', () => {
  class Store {
    load(): Record<string, unknown> {
      return {foo: 'bad state'};
    }

    save(_: Record<string, unknown>): void {}
  }
  const flags = new Flags(new Store());
  const foo = flags.register({
    id: 'foo',
    defaultValue: false,
    description: 'some description',
  });

  expect(foo.isOverridden()).toEqual(false);
});

test('number flag defaults and clamps', () => {
  const flags = new Flags(new TestFlagStore());
  const n = flags.registerNumber({
    id: 'hop',
    defaultValue: 2,
    description: '',
    minValue: 0,
    maxValue: 5,
  });
  expect(n.get()).toEqual(2);
  expect(n.isOverridden()).toEqual(false);
  n.set(99);
  expect(n.get()).toEqual(5);
  expect(n.isOverridden()).toEqual(true);
  n.reset();
  expect(n.isOverridden()).toEqual(false);
  expect(n.get()).toEqual(2);
});

test('number flag overrides are persisted in v2 storage', () => {
  const store = new TestFlagStore();
  const flagsA = new Flags(store);
  const hopA = flagsA.registerNumber({
    id: 'hop',
    defaultValue: 1,
    description: '',
    minValue: 0,
    maxValue: 10,
  });
  hopA.set(7);

  const flagsB = new Flags(store);
  const hopB = flagsB.registerNumber({
    id: 'hop',
    defaultValue: 1,
    description: '',
    minValue: 0,
    maxValue: 10,
  });
  expect(hopB.get()).toEqual(7);
  expect(hopB.isOverridden()).toEqual(true);
});

test('cannot register number flag with same id as boolean', () => {
  const flags = new Flags(new TestFlagStore());
  flags.register({
    id: 'same',
    defaultValue: false,
    description: '',
  });
  expect(() =>
    flags.registerNumber({
      id: 'same',
      defaultValue: 0,
      description: '',
      minValue: 0,
      maxValue: 1,
    }),
  ).toThrow('Flag with id "same" is already registered.');
});
