'use strict';
// A native addon can work on threads of its own, where Node sees nothing. This
// wraps what an addon exports, so that we know when it was called and only then
// need to be careful. Anything that cannot be wrapped makes the answer "no", and
// the caller goes on being careful all the time.

const EventEmitter = require('node:events');
const path = require('node:path');
const { types } = require('node:util');

// Synchronous helpers over buffers: they start nothing.
const PURE = /[\\/](bufferutil|utf-8-validate|msgpackr-extract)[^\\/]*[\\/]/;
// Addons that compute, compile or watch files. None of them talks to a database
// server, so Postgres does not have to be told the time on their account.
const NO_SERVER = /bcrypt|argon2|sharp|msgpackr|bufferutil|utf-8-validate|next[\\/+-]swc|@swc|rollup|lightningcss|tailwindcss|fsevents|better.sqlite3|node_sqlite3/i;
// Judge a file by its package, not by what the project's folders are called.
const packagePath = (file) => {
  const at = file.lastIndexOf('node_modules');
  return at < 0 ? path.basename(file) : file.slice(at + 'node_modules'.length);
};

const known = new WeakSet(); // prototypes and objects whose methods we watch
const relays = new WeakMap(); // the app's callbacks -> what the addon gets instead

// Values that cannot lead back into the addon.
const inert = (value) => value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || types.isAnyArrayBuffer(value) ||
  types.isDate(value) || types.isNativeError(value) || types.isMap(value) || types.isSet(value) || types.isRegExp(value);

// Only functions written in the addon are wrapped where values pass back and
// forth: the app's own objects and callbacks come back too, and stay as they are.
const isNative = (fn) => Function.prototype.toString.call(fn).endsWith('{ [native code] }');

// The functions a value offers, its own and inherited ones.
function methodsOf(object) {
  const found = new Map();
  for (let p = object; p && p !== Object.prototype && p !== Function.prototype && p !== Array.prototype && p !== EventEmitter.prototype; p = Object.getPrototypeOf(p)) {
    for (const key of Reflect.ownKeys(p)) {
      const value = Object.getOwnPropertyDescriptor(p, key).value;
      if (key !== 'constructor' && typeof value === 'function' && !found.has(key)) found.set(key, { home: p, value });
    }
  }
  return found;
}

function watch(module, hooks) {
  let whole = true;
  // What the addon hands out is watched too: an object's methods, on the object.
  const adopt = (value, depth = 0) => {
    if (typeof value === 'function') return !isNative(value);
    if (inert(value) || known.has(value) || known.has(Object.getPrototypeOf(value))) return true;
    const methods = [...methodsOf(value)].filter(([, { value: fn }]) => isNative(fn));
    if (methods.length && !Object.isExtensible(value)) return false;
    for (const [key, { home, value: fn }] of methods) {
      const own = Object.getOwnPropertyDescriptor(value, key);
      if (own && !own.configurable && !own.writable) return false;
      const watched = home === value ? method(fn) : patchable(home, key, fn);
      Object.defineProperty(value, key, own ? { value: watched } : { configurable: true, writable: true, value: watched });
    }
    known.add(value);
    if (depth > 4) return true; // plain data nested this deep, or a cycle
    return Object.keys(value).slice(0, 50).every((key) => typeof value[key] === 'function' || adopt(value[key], depth + 1));
  };
  // Returns what the app should get in place of the value.
  const inspect = (value) => {
    if (typeof value === 'function') return isNative(value) ? wrapFunction(value) : value;
    if (!adopt(value)) hooks.hidden();
    return value;
  };

  // The app's callbacks see what the addon passes them.
  const relay = (value) => {
    if (typeof value !== 'function') return value;
    let proxy = relays.get(value);
    if (!proxy) {
      proxy = new Proxy(value, {
        apply: (target, self, args) => Reflect.apply(target, self, args.map(inspect)),
      });
      relays.set(value, proxy);
    }
    return proxy;
  };

  const call = (fn, self, args) => {
    const result = hooks.call(() => Reflect.apply(fn, self, args.map(relay)));
    if (types.isPromise(result)) return result.then(inspect);
    return result === self ? result : inspect(result);
  };

  const method = (fn) => function watched(...args) {
    return call(fn, this, args);
  };

  // Read the prototype each time: the app may have patched it.
  const patchable = (home, key, fn) => function watched(...args) {
    return call(Object.getOwnPropertyDescriptor(home, key)?.value ?? fn, this, args);
  };

  const wrapFunction = (fn) => {
    const methods = fn.prototype ? methodsOf(fn.prototype) : new Map();
    const statics = Reflect.ownKeys(fn).filter((key) => !['length', 'name', 'prototype', 'arguments', 'caller'].includes(key));
    if (!methods.size && !statics.length) {
      return new Proxy(fn, {
        apply: (target, self, args) => call(target, self, args),
        construct(target, args, newTarget) {
          return inspect(hooks.call(() => Reflect.construct(target, args.map(relay), newTarget)));
        },
      });
    }
    // A class: a subclass, so that the app's own subclasses are watched too.
    const Watched = class extends fn {
      constructor(...args) {
        hooks.call(() => super(...args.map(relay)));
      }
    };
    Object.defineProperty(Watched, 'name', { configurable: true, value: fn.name });
    for (const [key, { home, value }] of methods) {
      Object.defineProperty(Watched.prototype, key, {
        configurable: true,
        writable: true,
        value: patchable(home, key, value),
      });
    }
    for (const key of statics) {
      const value = Object.getOwnPropertyDescriptor(fn, key).value;
      if (typeof value === 'function') {
        Object.defineProperty(Watched, key, { configurable: true, writable: true, value: method(value) });
      } else if (!adopt(value)) whole = false;
    }
    known.add(Watched.prototype);
    return new Proxy(Watched, { apply: (target, self, args) => call(fn, self, args) });
  };

  const wrapObject = (object, depth) => {
    const properties = Object.getOwnPropertyDescriptors(object);
    let changed = false;
    for (const key of Reflect.ownKeys(properties)) {
      const property = properties[key];
      if (!('value' in property)) {
        whole = false;
        continue;
      }
      const value = property.value;
      let next = value;
      if (typeof value === 'function') next = wrapFunction(value);
      else if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && depth < 2) next = wrapObject(value, depth + 1);
      else if (!adopt(value)) whole = false;
      if (next !== value) {
        property.value = next;
        changed = true;
      }
    }
    return changed ? Object.create(Object.getPrototypeOf(object), properties) : object;
  };

  try {
    const exported = module.exports;
    if (typeof exported === 'function') module.exports = wrapFunction(exported);
    else if (exported && typeof exported === 'object') module.exports = wrapObject(exported, 0);
  } catch {
    whole = false;
  }
  return whole;
}

module.exports = { watch, packagePath, PURE, NO_SERVER };
