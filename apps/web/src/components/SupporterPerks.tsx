import { tr, chinese } from '../lib/language.ts';
import { Check, Minus } from 'lucide-react';

const sections = [
  [
    'Trips & expenses',
    '旅行与支出',
    [
      ['Trips, guests & saved groups', '旅行、访客和常用分组'],
      ['Couples & shared wallet', '情侣分账和共享钱包'],
      ['Equal, custom & item splits', '均分、自定义和按项目分账'],
      ['Claim items together', '共同认领收据项目'],
      ['Unlimited receipt scans on device', '不限次数本地扫描收据'],
      ['Batch scans & duplicate alerts', '批量扫描和重复提醒'],
      ['Voice & quick entry', '语音和快速记账'],
      ['Templates & local recurring bills', '模板和重复记账'],
      ['Offline entry & sync', '离线记账和同步'],
      ['Bank & Splitwise CSV import', '银行及 Splitwise CSV 导入'],
    ],
  ],
  [
    'Travel & budgets',
    '行程与预算',
    [
      ['Itinerary & cost estimates', '共享行程和费用估算'],
      ['Packing & savings goals', '打包清单和储蓄目标'],
      ['17 currencies & card fees', '17 种货币和刷卡手续费'],
      ['Cash & exchange gains or losses', '现金和汇兑损益'],
      ['Budgets & daily targets', '预算和每日目标'],
      ['Spending forecasts', '支出预测'],
    ],
  ],
  [
    'Payments & reports',
    '结算与报告',
    [
      ['PayNow QR & reminders', 'PayNow 收款码和提醒'],
      ['Partial & foreign payments', '部分付款和外币付款'],
      ['Payment screenshots', '付款截图'],
      ['Activity & expense reviews', '活动记录和费用复核'],
      ['Export trips · CSV & PDF', '导出 CSV 和 PDF'],
      ['Trip ZIP with photos', '含照片的旅行 ZIP 压缩包'],
      ['Reimbursement reports', '报销报告'],
      ['Trip recaps & story images', '旅行回顾和分享图片'],
      ['Trip & country comparisons', '旅行与国家对比'],
      ['ChickAA Wrapped', 'ChickAA 年度回顾'],
    ],
  ],
  [
    'Personalisation',
    '个性化',
    [
      ['Covers, themes & chick icons', '封面、主题和小鸡图标'],
      ['English & Simplified Chinese', '英文和简体中文'],
      ['Device lock & alerts', '设备锁和提醒'],
    ],
  ],
] as const;
const label = (en: string, zh: string) => (chinese ? zh : en);

function Mark({ included = true }: { included?: boolean }) {
  const Icon = included ? Check : Minus;
  return (
    <>
      <Icon aria-hidden size={19} strokeWidth={2.8} className={included ? 'mx-auto text-owed' : 'mx-auto text-ink-500'} />
      <span className="sr-only">{included ? label('Included', '包含') : label('Not included', '不包含')}</span>
    </>
  );
}
export function SupporterPerks({ mine = false }: { mine?: boolean }) {
  return (
    <div data-testid="supporter-perks">
      <table className="tier-table" aria-label={tr('Compare free & Supporter features')}>
        <colgroup>
          <col />
          <col style={{ width: '20%' }} />
          <col style={{ width: '28%' }} />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{label('Feature', '功能')}</th>
            <th scope="col">
              {label('Free', '免费')}
              <small>S$0</small>
            </th>
            <th scope="col">
              {label('Supporter', '支持者')}
              <small>{label('S$5 once', '一次 S$5')}</small>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">{label('Receipt photos per expense', '每笔支出的收据照片')}</th>
            <td>1</td>
            <td>5</td>
          </tr>
          <tr>
            <th scope="row">{label('DeepSeek credits included', '赠送 DeepSeek 扫描次数')}</th>
            <td>0</td>
            <td>{label('20 once', '一次 20 次')}</td>
          </tr>
          {[
            label('Sponsor group photo storage', '全团扩充照片空间'),
            label('Share scan credits', '共享扫描额度'),
            label('Cloud backup & sync', '云端备份及同步'),
            label('Run repeats on the server', '服务器自动重复记账'),
          ].map((title) => (
            <tr key={title}>
              <th scope="row">{title}</th>
              <td>
                <Mark included={false} />
              </td>
              <td>
                <Mark />
              </td>
            </tr>
          ))}
          <tr>
            <th scope="row">{tr('Supporter badge')}</th>
            <td>
              <Mark included={false} />
            </td>
            <td>
              <Mark />
            </td>
          </tr>
        </tbody>
        {sections.map(([en, zh, rows]) => (
          <tbody key={en}>
            <tr>
              <th scope="rowgroup" colSpan={3}>
                {label(en, zh)}
              </th>
            </tr>
            {rows.map(([title, cn]) => (
              <tr key={title}>
                <th scope="row">{label(title, cn)}</th>
                <td>
                  <Mark />
                </td>
                <td>
                  <Mark />
                </td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <p className="mt-4 text-sm text-ink-700">
        {mine
          ? label(
              'Your Supporter extras include a badge and storage for up to five receipt photos per expense.',
              '你的支持者权益包括徽章及每笔支出最多五张收据照片。',
            )
          : label(
              'Supporter helps pay for cloud services. A qualifying referral gives both friends a month.',
              '支持者赞助用于扩充照片空间。成功邀请后双方各获一个月支持者权益。',
            )}
      </p>
      <p className="mt-2 text-sm">
        {label(
          'When a Supporter owns a trip, everyone gets five photos per expense. The owner chooses how many credits to share. Only lifetime membership includes 20 starter scans. Anyone can buy 50 for S$2 when DeepSeek is available.',
          '支持者创建的旅行全员每笔可上传五张照片。团主可设置共享扫描次数。仅终身支持者获赠 20 次扫描。DeepSeek 可用时，所有人均可用 S$2 购买 50 次扫描。',
        )}
      </p>
      <a className="mt-2 inline-block py-2 text-sm font-bold text-tangerine-600 underline" href="/ChickAA-Features.pdf" download>
        {label('Download feature poster (PDF)', '下载功能海报 (PDF)')}
      </a>
    </div>
  );
}
