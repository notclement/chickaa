import { ArrowRight } from 'lucide-react';
import { InstallCard } from '../components/InstallCard.tsx';
import { TravelArt } from '../components/TravelArt.tsx';
import { ButtonLink } from '../ui/index.tsx';

export function WelcomeScreen() {
  return (
    <>
      <section className="mx-auto grid max-w-lg items-center gap-3 pb-8 pt-3 text-center lg:min-h-[70dvh] lg:max-w-none lg:grid-cols-2 lg:gap-6 lg:py-12 lg:text-left">
        <TravelArt className="mx-auto w-full max-w-[min(24rem,43svh)] text-tangerine-600 lg:order-last lg:max-w-none" />
        <div>
          <h1 className="text-[clamp(2rem,9vw,3rem)] font-bold leading-[1.08] tracking-[-0.05em] lg:text-[clamp(3rem,4.65vw,3.65rem)]">
            Travel together.<br />
            <span className="text-tangerine-600">Split with ease.</span>
          </h1>
          <p className="mx-auto mt-5 max-w-sm text-pretty leading-relaxed text-ink-700 sm:text-lg lg:mx-0 lg:max-w-md">
            Track shared expenses in any currency. ChickAA works out who owes whom so you can settle up with fewer transfers.
          </p>
          <div className="mt-7 grid gap-3 sm:flex sm:justify-center lg:justify-start">
            <ButtonLink to="/register">Create account <ArrowRight size={18} aria-hidden /></ButtonLink>
            <ButtonLink to="/login" variant="secondary">Log in</ButtonLink>
          </div>
        </div>
      </section>
      <div className="mx-auto max-w-lg"><InstallCard /></div>
    </>
  );
}
