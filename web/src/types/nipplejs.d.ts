// Minimal ambient types for nipplejs (the package ships no declarations).
declare module 'nipplejs' {
  export interface JoystickVector {
    x: number;
    y: number;
  }

  export interface JoystickAngle {
    degree: number;
    radian: number;
  }

  export interface JoystickDirection {
    x: 'left' | 'right' | null;
    y: 'up' | 'down' | null;
    angle: string;
  }

  export interface JoystickData {
    angle: JoystickAngle;
    vector: JoystickVector;
    force: number;
    distance: number;
    direction?: JoystickDirection;
    instance?: unknown;
    position?: { x: number; y: number };
    pressure?: number;
  }

  export interface JoystickManager {
    on(event: 'start' | 'end' | 'move' | 'dir' | 'plain', handler: (evt: Event, data: JoystickData) => void): void;
    off(event: 'start' | 'end' | 'move' | 'dir' | 'plain', handler: (evt: Event, data: JoystickData) => void): void;
    destroy(): void;
  }

  export interface JoystickOptions {
    zone: HTMLElement;
    mode?: 'static' | 'semi' | 'dynamic';
    color?: string;
    size?: number;
    position?: { left?: string; top?: string; right?: string; bottom?: string };
    threshold?: number;
    restOpacity?: number;
    catchDistance?: number;
    multitouch?: boolean;
    maxNumberOfNipples?: number;
    dataOnly?: boolean;
    [key: string]: unknown;
  }

  export interface NippleJs {
    create(options: JoystickOptions): JoystickManager;
    factory(options: JoystickOptions): JoystickManager;
  }

  const nipplejs: NippleJs;
  export default nipplejs;
}
