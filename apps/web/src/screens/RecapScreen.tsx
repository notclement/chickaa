import {tr} from '../lib/language.ts';
import {RecapImage} from '../components/RecapImage.tsx';
import { useFreshMe } from '../auth/useFreshMe.ts';
import type { ExpenseListResponse } from "@chickaa/contracts";
import { useMemo } from "react";
import { useParams } from "react-router";
import { api, errorMessage } from "../api/client.ts";
import { useApi } from "../api/useApi.ts";
import { useMe } from "../auth/AuthContext.tsx";
import { prettyDate } from "../components/ExpenseRow.tsx";
import { SupporterLock } from "../components/SupporterLock.tsx";
import { CATEGORY } from "../lib/categories.ts";
import { money } from "../lib/money.ts";
import { isSupporter } from "../lib/supporter.ts";
import { percentOf, tripStats } from "../lib/tripStats.ts";
import { useTrip } from "../lib/useTrip.ts";
import {
  Avatar,
  Card,
  ErrorState,
  Loading,
  ScreenTitle,
} from "../ui/index.tsx";

/** Trip recap (a Supporter extra): where the money went, who paid, and a few fun facts. All on the phone. */
export function RecapScreen() {
  const { id } = useParams();
  const me = useMe();
  useFreshMe();
  const { trip, nameOf, error: tripError, reload } = useTrip(id);
  const list = useApi(
    () => api<ExpenseListResponse>(`/trips/${id}/expenses`),
    [id],
  );
  const stats = useMemo(
    () =>
      trip && list.data
        ? tripStats(
            list.data.expenses,
            trip.members.map((m) => m.userId),
          )
        : null,
    [trip, list.data],
  );

  if (tripError || list.error)
    return (
      <ErrorState
        message={errorMessage(tripError ?? list.error)}
        onRetry={reload}
      />
    );
  if (!trip || !stats) return <Loading />;
  const cur = trip.baseCurrency;
  const back = `/trips/${trip.id}`;
  if (!isSupporter(me)) {
    return (
      <div className="space-y-4">
        <ScreenTitle title={tr("Trip recap")} subtitle={trip.name} back={back} />
        <SupporterLock what="Trip recap" />
      </div>
    );
  }
  if (stats.count === 0) {
    return (
      <div className="space-y-4">
        <ScreenTitle title={tr("Trip recap")} subtitle={trip.name} back={back} />
        <Card className="text-center text-ink-700">
          Add some expenses and your recap appears here.
        </Card>
      </div>
    );
  }

  const myExpenses=list.data!.expenses.flatMap(e=>{
    const part=e.splits.find(r=>r.userId===me.id);
    return part?[{...e,baseAmount:part.baseAmount}]:[];
  });
  const personal=tripStats(myExpenses,[me.id]);
  const averageDay=(stats.total+BigInt(Math.floor(stats.days/2)))/BigInt(stats.days||1);
  const people = trip.members.length || 1;
  const maxDay = stats.byDay.reduce((m, d) => (d.total > m ? d.total : m), 0n);
  const maxPerson = stats.byPerson.reduce(
    (m, p) => (p.paid > m ? p.paid : p.share > m ? p.share : m),
    0n,
  );
  const topCat = stats.byCategory[0]!;
  const topPayer = stats.byPerson[0]!;

  return (
    <div className="space-y-4" data-testid="recap">
      <ScreenTitle title={tr("Trip recap")} subtitle={trip.name} back={back} />

      <RecapImage name={trip.name} stats={stats} currency={cur}/>
      <section className="grid grid-cols-3 gap-2 text-center">
        {[
          ["Spent", money(stats.total, cur)],
          ["Average", (stats.total % BigInt(people) ? "≈ " : "") + money((stats.total + BigInt(Math.floor(people / 2))) / BigInt(people), cur)],
          ["Expenses", String(stats.count)],
        ].map(([label, value]) => (
          <div
            key={label}
            className="rounded-3xl bg-white p-3 shadow-sm ring-1 ring-ink-900/5"
          >
            <div className="text-[11px] font-semibold uppercase tracking-wider text-ink-500">
              {label}
            </div>
            <div
              className="mt-1 text-lg font-extrabold tabular-nums"
              data-testid={`recap-${label!.toLowerCase().replace(" ", "-")}`}
            >
              {value}
            </div>
          </div>
        ))}
      </section>

      {personal.count>0 && <Card>
        <h2 className="font-bold">My spending</h2>
        <p className="my-2 text-sm">My share across {personal.count} expenses · <b>{money(personal.total,cur)}</b></p>
        {personal.byCategory.map(r=><p key={r.category} className="flex justify-between py-1 text-sm">
          {CATEGORY[r.category].label}<b>{money(r.total,cur)}</b></p>)}
      </Card>}
      <Card>
        <h2 className="font-bold">Where the money went</h2>
        <ul className="mt-3 space-y-3" data-testid="recap-categories">
          {stats.byCategory.map((c) => {
            const pct = percentOf(c.total, stats.total);
            return (
              <li key={c.category}>
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold">
                    <span aria-hidden>{CATEGORY[c.category].emoji}</span>{" "}
                    {CATEGORY[c.category].label}
                    <span className="font-normal text-ink-500">
                      {" "}
                      · {c.count}
                    </span>
                  </span>
                  <span className="tabular-nums">
                    {money(c.total, cur)}{" "}
                    <span className="text-ink-500">· {Math.round(pct)}%</span>
                  </span>
                </div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-ink-900/5">
                  <div
                    className="h-full rounded-full bg-tangerine-500"
                    style={{ width: `${Math.max(pct, 1.5)}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card>
        <h2 className="font-bold">Who paid, who used</h2>
        <p className="mt-1 text-xs text-ink-500">
          <span className="mr-1 inline-block size-2.5 rounded-full bg-owed align-middle" />{" "}
          paid
          <span className="ml-3 mr-1 inline-block size-2.5 rounded-full bg-sun-400 align-middle" />{" "}
          their share
        </p>
        <ul className="mt-3 space-y-3">
          {stats.byPerson.map((p) => (
            <li key={p.userId} className="flex items-center gap-3">
              <Avatar name={nameOf(p.userId)} id={p.userId} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="truncate font-semibold">
                    {p.userId === me.id ? "You" : nameOf(p.userId)}
                  </span>
                  <span className="shrink-0 tabular-nums text-ink-700">
                    {money(p.paid, cur)} / {money(p.share, cur)}
                  </span>
                </div>
                <div className="mt-1 space-y-1">
                  <div
                    className="h-2 rounded-full bg-owed"
                    style={{
                      width: `${Math.max(percentOf(p.paid, maxPerson), 1)}%`,
                    }}
                  />
                  <div
                    className="h-2 rounded-full bg-sun-400"
                    style={{
                      width: `${Math.max(percentOf(p.share, maxPerson), 1)}%`,
                    }}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      {stats.byDay.length > 1 && (
        <Card>
          <h2 className="font-bold">Day by day</h2>
          <p className="text-sm text-ink-700">{stats.days} spending days · {money(averageDay,cur)} average · {stats.byDay.filter(d=>d.total>averageDay).length} above average</p>
          <details className="mt-2 text-sm"><summary>Compare daily totals</summary>
            {stats.byDay.map((d,i)=><p key={d.date} className="flex justify-between py-1">
              {prettyDate(d.date)} <span>{money(d.total,cur)} {i>0&&' ('+money(d.total-stats.byDay[i-1]!.total,cur,{signed:true})+')'}</span></p>)}
          </details>
          <div className="mt-3 overflow-x-auto pb-1">
            <div
              className="flex h-36 min-w-full items-end gap-1"
              style={{ width: `${Math.max(stats.byDay.length * 28, 100)}px` }}
            >
              {stats.byDay.map((d) => (
                <div
                  key={d.date}
                  className="flex h-full max-w-10 flex-1 flex-col items-center justify-end gap-1"
                  title={`${prettyDate(d.date)}: ${money(d.total, cur)}`}
                >
                  <div
                    className="w-full rounded-t-lg bg-tangerine-500"
                    style={{
                      height: `${Math.max(percentOf(d.total, maxDay), 3)}%`,
                    }}
                  />
                  <div className="text-[10px] tabular-nums text-ink-500">
                    {d.date.slice(8)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      <Card>
        <h2 className="font-bold">Fun facts</h2>
        <ul className="mt-2 space-y-2 text-sm" data-testid="recap-facts">
          {stats.biggest && (
            <li>
              💸 Biggest splurge: <b>{stats.biggest.description}</b> (
              {money(stats.biggest.baseAmount, cur)})
            </li>
          )}
          {stats.busiestDay && (
            <li>
              📅 Busiest day: <b>{prettyDate(stats.busiestDay.date)}</b> (
              {money(stats.busiestDay.total, cur)})
            </li>
          )}
          <li>
            {CATEGORY[topCat.category].emoji} Top category:{" "}
            <b>{CATEGORY[topCat.category].label}</b> (
            {Math.round(percentOf(topCat.total, stats.total))}% of the trip)
          </li>
          {topPayer.paid > 0n && (
            <li>
              🦸 Paid the most:{" "}
              <b>
                {topPayer.userId === me.id ? "You" : nameOf(topPayer.userId)}
              </b>{" "}
              ({money(topPayer.paid, cur)})
            </li>
          )}
          {stats.byCurrency.length > 1 && (
            <li>
              🌏 {stats.byCurrency.length} currencies:{" "}
              {stats.byCurrency.map((c) => c.currency).join(", ")}
            </li>
          )}
          <li>
            🗓️ Spending on {stats.days} day{stats.days === 1 ? "" : "s"}, about{" "}
            {money(averageDay, cur)} a day
          </li>
        </ul>
      </Card>
    </div>
  );
}
