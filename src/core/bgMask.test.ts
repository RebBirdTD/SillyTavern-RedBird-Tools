import { describe, expect, it } from 'vitest';
import { maskFor, type ImageTone } from './bgMask';
import { shadeFor } from './quote';

const paper: ImageTone = { hi: [240, 230, 205], lo: [205, 190, 160] };
const night: ImageTone = { hi: [60, 60, 80], lo: [5, 5, 10] };
const T = ['#ececf1'];

describe('maskFor', () => {
  it('自动：盖黑、浅色字，深浅和以前一样', () => {
    expect(maskFor(undefined, undefined, paper, T)).toEqual({ color: [0, 0, 0], alpha: shadeFor(paper.hi, T), light: true });
    expect(maskFor({ mode: 'auto', color: '#ffffff', alpha: 80 }, 'darkest', night, T).alpha).toBe(shadeFor(night.hi, T));
  });
  it('以前选过「最暗」「浅一点」的，效果不变', () => {
    expect(maskFor(undefined, 'darkest', night, T).alpha).toBeCloseTo(shadeFor(night.hi, T) + 0.4);
    expect(maskFor(undefined, 'lighter', night, T).alpha).toBeCloseTo(shadeFor(night.hi, T) - 0.15);
  });
  it('原图：浅的图用深色字，暗的图用浅色字', () => {
    expect(maskFor({ mode: 'none', color: '#000000', alpha: 50 }, undefined, paper, T)).toMatchObject({ alpha: 0, light: false });
    expect(maskFor({ mode: 'none', color: '#000000', alpha: 50 }, undefined, night, T)).toMatchObject({ alpha: 0, light: true });
  });
  it('自己调：看盖完以后是深是浅', () => {
    expect(maskFor({ mode: 'custom', color: '#ffffff', alpha: 80 }, undefined, night, T).light).toBe(false);
    expect(maskFor({ mode: 'custom', color: '#000000', alpha: 70 }, undefined, paper, T).light).toBe(true);
    expect(maskFor({ mode: 'custom', color: '#ffffff', alpha: 70 }, undefined, null, T).light).toBe(false);
  });
  it('坏的设置不出错', () => {
    expect(maskFor({ mode: 'custom', color: 'red', alpha: NaN }, undefined, night, T)).toMatchObject({ color: [0, 0, 0], alpha: 0 });
  });
});
