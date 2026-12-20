import {
  formatCampaignMoney,
  getCampaignDelivery,
} from '@/lib/advertise/campaign-budget';
import type { AdCampaignSummary } from '@/lib/advertise/ad-campaign-client';
import { CampaignPayment } from '../campaign-payment';
import styles from '../advertise.module.css';

const counts = new Intl.NumberFormat('en-IN');

export function CampaignList({
  campaigns,
}: {
  campaigns: AdCampaignSummary[];
}) {
  if (campaigns.length === 0) return null;
  return (
    <section className={styles.adGroup} aria-labelledby="saved-campaigns">
      <h2 id="saved-campaigns">Campaigns</h2>
      <ul className={styles.adList}>
        {campaigns.map((campaign) => {
          const { id, headline, budgetPaise } = campaign;
          const { views, clicks } = getCampaignDelivery(budgetPaise);
          return (
            <li className={`${styles.adRow} ${styles.campaignRow}`} key={id}>
              <span>
                <strong>{headline}</strong>
                <small>
                  Up to {counts.format(views)} views or {counts.format(clicks)}{' '}
                  clicks · Shared budget
                </small>
              </span>
              <small>{formatCampaignMoney(budgetPaise)}</small>
              <CampaignPayment campaign={campaign} />
            </li>
          );
        })}
      </ul>
      <p className={styles.subtitle}>
        Campaigns in this local preview use test payments and do not serve ads.
      </p>
    </section>
  );
}
