import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import Hero from '../Hero';

function SearchTarget() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}

describe('首页首屏', () => {
  it('点击搜索跳转到结果页，去除首尾空格并正确编码特殊字符', () => {
    render(
      <MemoryRouter>
        <Hero />
        <SearchTarget />
      </MemoryRouter>,
    );

    const input = screen.getByRole('searchbox', { name: '搜索商品' });
    fireEvent.change(input, { target: { value: '  书包 A+B & 相机  ' } });
    fireEvent.click(screen.getByRole('button', { name: '搜索' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      '/search?q=' + encodeURIComponent('书包 A+B & 相机'),
    );
  });

  it('搜索框只含空格时留在首页并把焦点交还输入框', () => {
    render(
      <MemoryRouter>
        <Hero />
        <SearchTarget />
      </MemoryRouter>,
    );
    const input = screen.getByRole('searchbox', { name: '搜索商品' });
    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(input).toHaveFocus();
    expect(screen.getByRole('status').textContent).toBe('/');
  });

  it('角色插画不进入可访问名称，两个主要入口保留真实路由', () => {
    render(
      <MemoryRouter>
        <Hero />
      </MemoryRouter>,
    );
    const hero = within(screen.getByRole('region', { name: /让闲置好物.*在校园里流动起来/ }));
    expect(hero.getByRole('heading', { level: 1 })).toHaveTextContent('让闲置好物');
    expect(hero.queryByRole('img')).not.toBeInTheDocument();
    expect(hero.getByRole('link', { name: '逛逛集市' })).toHaveAttribute('href', '/market');
    expect(hero.getByRole('link', { name: '发布闲置' })).toHaveAttribute('href', '/publish');
  });
});
