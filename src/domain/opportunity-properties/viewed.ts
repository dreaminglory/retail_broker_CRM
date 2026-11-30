import type { OpportunityPropertyWithProperty, PropertyLinkStatus } from './types';

/** A candidate link: the only kind with a status. */
export type CandidateLink = OpportunityPropertyWithProperty & {
  relation: 'candidate';
  status: PropertyLinkStatus;
};

/**
 * The deal page's "Viewed properties" panel (deal.png): the candidates offered or seen, not the
 * rejected ones. A seller or landlord deal's subject link has no status and is shown in its own
 * card, so it is left out here.
 */
export function viewedPropertyLinks(links: OpportunityPropertyWithProperty[]): CandidateLink[] {
  return links.filter(
    (link): link is CandidateLink =>
      link.relation === 'candidate' && link.status !== null && link.status !== 'rejected',
  );
}
