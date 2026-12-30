import { useRef, type FormEvent } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import cyclist from '../assets/campus/student-buyer.webp';
import reader from '../assets/campus/student-seller.webp';

export default function Hero() {
  const navigate = useNavigate();
  const searchInput = useRef<HTMLInputElement>(null);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const keyword = searchInput.current?.value.trim();
    if (!keyword) {
      searchInput.current?.focus();
      return;
    }
    navigate(`/search?q=${encodeURIComponent(keyword)}`);
  };

  return (
    <section aria-labelledby="home-title" className="home-masthead">
      <div className="campus-hero relative mx-auto flex max-w-[1370px] flex-col items-center justify-center pb-4 pt-6 text-center">
        <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1 px-1.5 md:block md:px-0">
          <img
            width={1024}
            height={831}
            src={cyclist}
            alt=""
            aria-hidden="true"
            className="campus-student left-0"
          />
          <h1
            id="home-title"
            className="font-extrabold leading-[1.18] tracking-[-0.025em] text-ink"
          >
            让闲置好物
            <span className="block text-accent-600">在校园里流动起来</span>
          </h1>
          <img
            width={1024}
            height={819}
            src={reader}
            alt=""
            aria-hidden="true"
            className="campus-student right-0"
          />
        </div>
        <form
          role="search"
          aria-label="搜索校园闲置"
          onSubmit={handleSearch}
          className="campus-search relative mt-4 flex items-center gap-2 rounded-full border border-accent-200 bg-white p-1 pl-4 shadow-sm shadow-accent-900/10 transition-shadow focus-within:border-accent-500 focus-within:ring-4 focus-within:ring-accent-500/10 lg:gap-3 xl:mt-5 xl:pl-5"
        >
          <Search aria-hidden="true" className="size-5 shrink-0 text-ink-muted xl:size-6" />
          <input
            ref={searchInput}
            type="search"
            name="q"
            aria-label="搜索商品"
            placeholder="搜索想要的好物"
            className="min-w-0 flex-1 bg-transparent text-base font-medium text-ink placeholder:text-ink-secondary focus-visible:outline-none xl:text-xl"
          />
          <button
            type="submit"
            className="h-11 shrink-0 rounded-full bg-accent-600 px-6 text-base font-bold text-white md:px-4 lg:px-6 transition-colors hover:bg-accent-700 xl:h-12 xl:min-w-[104px] xl:text-xl"
          >
            搜索
          </button>
        </form>
        <div className="relative mt-2 flex items-center gap-4 text-base font-semibold text-accent-600 sm:gap-6 lg:text-lg xl:mt-4 xl:gap-10 xl:text-[1.375rem]">
          <Link
            to="/market"
            className="inline-flex min-h-11 items-center gap-1 rounded-md hover:text-accent-500"
          >
            逛逛集市
            <ChevronRight aria-hidden="true" size={20} strokeWidth={2.5} />
          </Link>
          <span aria-hidden="true" className="h-5 border-l border-accent-300 xl:h-6" />
          <Link
            to="/publish"
            className="inline-flex min-h-11 items-center gap-1 rounded-md hover:text-accent-500"
          >
            发布闲置
            <ChevronRight aria-hidden="true" size={20} strokeWidth={2.5} />
          </Link>
        </div>
      </div>
    </section>
  );
}
