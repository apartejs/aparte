/**
 * `@aparte/core/kit`: what a kit of components is made with. A kit of classes needs nothing here.
 */
export { defineKit, mountedRoles } from './roles/mounted.js';
export { filterGroups } from './roles/filter.js';
export { answersEscape } from './utils/escape-key.js';
export type * from './roles/contract.js';
export type { AparteKit, RoleClass, RoleClasses, RoleMount, RoleSlot } from './roles/web.js';
