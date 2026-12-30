import { Link } from 'react-router-dom';
import BrandLogo from './BrandLogo';
import student from '../assets/campus/welcome.webp';

type AuthWelcomeProps = {
  mode: 'login' | 'register' | 'forgot';
  modal?: boolean;
};

// 欢迎插画固定在左下角，窄屏时在标题右侧为关闭按钮预留空间。
export default function AuthWelcome({ mode, modal = false }: AuthWelcomeProps) {
  const brand = (
    <>
      <BrandLogo size={32} variant="glass" />
      <span className="text-lg font-bold tracking-tight">UniMart</span>
    </>
  );

  return (
    <div
      className={`campus-cover relative isolate flex shrink-0 flex-col justify-center overflow-hidden px-4 text-white md:min-h-[500px] md:w-[44%] md:justify-start md:p-8 ${modal ? 'min-h-[92px] pr-14' : 'min-h-[136px]'}`}
    >
      {modal ? (
        <div className="hidden items-center gap-2.5 md:flex">{brand}</div>
      ) : (
        <Link to="/" className="hidden w-fit items-center gap-2.5 md:inline-flex">
          {brand}
        </Link>
      )}
      <h2 className="ml-auto max-w-[48%] text-xl font-bold leading-tight tracking-tight sm:text-2xl md:mt-9 md:max-w-none md:text-[2rem]">
        {mode === 'forgot' ? (
          '账号帮助'
        ) : mode === 'register' ? (
          '加入校园集市'
        ) : (
          <>
            欢迎回到 <span className="block">UniMart</span>
          </>
        )}
      </h2>
      <img
        src={student}
        alt=""
        className="pointer-events-none absolute -bottom-1 left-0 -z-10 h-full max-w-[54%] select-none object-contain object-left-bottom sm:left-[5%] md:-bottom-2 md:-left-[7%] md:h-auto md:w-[119%] md:max-w-none"
      />
    </div>
  );
}
