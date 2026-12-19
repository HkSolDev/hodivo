import {
  formatCampaignMoney,
  getCampaignDelivery,
} from '@/lib/advertise/campaign-budget';
import type { AdCampaignSummary } from '@/lib/advertise/ad-campaign-client';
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
        {campaigns.map(({ id, headline, budgetPaise }) => {
          const { views, clicks } = getCampaignDelivery(budgetPaise);
          return (
            <li className={styles.adRow} key={id}>
              <span>
                <strong>{headline}</strong>
                <small>
                  Up to {counts.format(views)} views or {counts.format(clicks)}{' '}
                  clicks · Shared budget
                </small>
              </span>
              <small>
                {formatCampaignMoney(budgetPaise)} · Awaiting payment
              </small>
            </li>
          );
        })}
      </ul>
      <p className={styles.subtitle}>
        Checkout is unavailable in this preview. Campaigns here aren’t serving
        ads.
      </p>
    </section>
  );
}
