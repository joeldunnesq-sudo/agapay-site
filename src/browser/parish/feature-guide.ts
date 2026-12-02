(() => {
  interface GuideTool {
    name: string;
    description: string;
    firstStep: string;
    tab: ParishDashboardSection;
    destination?: string;
  }
  const topics: { name: string; tools: GuideTool[] }[] = [
    {
      name: 'Giving and almsgiving',
      tools: [
        {
          name: 'Giving Overview',
          tab: 'giving',
          description:
            'See giving trends and find your parish’s giving link and QR code. A familiar link makes it easier for parishioners to give again.',
          firstStep: 'Put the same giving link on your website and in your bulletin.',
        },
        {
          name: 'Funds & Alms',
          tab: 'options',
          description:
            'Offer clear destinations for regular stewardship and charitable gifts so people can support the purpose they intend.',
          firstStep: 'Review your active funds and give each one a plain-language description.',
        },
        {
          name: 'Fast reminders',
          tab: 'options',
          destination: 'parishFastReminders',
          description:
            'Invite people who opt in to pray, serve, and give alms as a fast begins. See how giving to the selected fund changes around the reminder.',
          firstStep:
            'Choose one fast, write a parish note, and preview a reminder for your Benevolence Fund or another charitable fund.',
        },
        {
          name: 'Campaigns',
          tab: 'campaigns',
          description:
            'Give a specific parish need a dedicated page with its purpose and progress. Parishioners can see what they are helping accomplish.',
          firstStep: 'Choose one well-defined need and explain what the parish will do with the gifts.',
        },
      ],
    },
    {
      name: 'Stewardship and reporting',
      tools: [
        {
          name: 'Giving History',
          tab: 'history',
          description:
            'Find and review individual gifts when a donor has a question or the treasurer needs to trace a transaction.',
          firstStep: 'Filter by a fund and date range you already know.',
        },
        {
          name: 'Givers',
          tab: 'givers',
          description:
            'Review donor records and statements so your parish can answer questions and prepare for year-end.',
          firstStep: 'Review a donor’s history and check which statement tools your parish has available.',
        },
        {
          name: 'Stewardship Health',
          tab: 'stewardship',
          description: 'Review patterns in giving and pledges to help council discuss how the parish is doing.',
          firstStep: 'Review a recent reporting period with your treasurer before the next council meeting.',
        },
      ],
    },
    {
      name: 'Parish life and communication',
      tools: [
        {
          name: 'Parish Life',
          tab: 'communications',
          description:
            'Publish announcements, prepare bulletins, share recordings, and coordinate ministries, signups, and prayer requests. Parishioners have one place to see what is happening and how they can participate.',
          firstStep: 'Connect the parish calendar and publish one timely announcement.',
        },
        {
          name: 'Parish Library',
          tab: 'library',
          description: 'Collect parish resources in one place so families and ministry leaders can find them again.',
          firstStep: 'Add a resource people often ask the parish office to send.',
        },
      ],
    },
    {
      name: 'Households and pastoral care',
      tools: [
        {
          name: 'Parish Directory',
          tab: 'directory',
          description:
            'Keep household and contact records current so staff can reach the right people and members can connect according to the parish’s privacy settings.',
          firstStep: 'Review a small group of households and check their sharing settings before inviting the parish.',
        },
        {
          name: 'Sacraments & Services',
          tab: 'sacraments',
          description:
            'Receive, review, and schedule service requests privately. Families and clergy can see the next step in the same place.',
          firstStep: 'Review which services you accept online and add the parish’s availability.',
        },
      ],
    },
    {
      name: 'Commerce and finances',
      tools: [
        {
          name: 'Commerce',
          tab: 'bookstore',
          description:
            'Manage bookstore orders and parish event sales in one place so volunteers can see what was ordered and what needs to be fulfilled.',
          firstStep: 'Add one bookstore item or review an upcoming parish event.',
        },
        {
          name: 'Monthly reconciliation',
          tab: 'reconcile',
          description:
            'Match Stripe payouts to bank deposits and review their fund allocations before council reviews the month.',
          firstStep: 'Choose a month for which you already have a bank statement.',
        },
        {
          name: 'Accounting',
          tab: 'accounting',
          description:
            'Manage budgets, transactions, and reports with the fund activity behind them. This gives the treasurer one record to work from.',
          firstStep: 'Review the parish’s chart of accounts and confirm who needs accounting access.',
        },
      ],
    },
  ];
  const sidebarAnchor = document.querySelector('[data-parish-guide-anchor]');
  const mobileSections = document.querySelector('#parishSectionsDialog nav');
  if (!sidebarAnchor && !mobileSections) return;
  sidebarAnchor?.insertAdjacentHTML(
    'beforebegin',
    `
    <button class="sidebar-link sidebar-link-button" type="button" data-open-feature-guide aria-haspopup="dialog">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h7a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H3zM21 5h-7a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h7z"/></svg>
      Parish feature guide
    </button>
  `
  );
  mobileSections?.insertAdjacentHTML(
    'beforeend',
    `
  <button class="mobile-tab-link" type="button" data-open-feature-guide aria-haspopup="dialog">
    <span>Parish feature guide</span>
  </button>
  `
  );
  document.body.insertAdjacentHTML(
    'beforeend',
    `
<dialog class="parish-feature-guide" id="parishFeatureGuide" aria-labelledby="parishFeatureGuideTitle">
  <div class="parish-feature-guide-content">
    <header>
      <div>
        <h2 id="parishFeatureGuideTitle">Parish feature guide</h2>
      </div>
      <form method="dialog"><button type="submit" class="btn btn-ghost btn-sm">Close</button></form>
    </header>
    <label>Jump to a tool<select id="parishFeatureGuideTopic"></select></label>
    <section aria-labelledby="parishFeatureGuideStep">
      <p class="parish-feature-guide-topic" data-guide-topic></p>
      <h3 id="parishFeatureGuideStep" tabindex="-1"></h3>
      <div id="parishFeatureGuideTools"></div>
    </section>
    <footer>
      <button type="button" class="btn btn-ghost" id="parishFeatureGuideBack">Back</button>
      <button type="button" class="btn btn-gold" id="parishFeatureGuideNext">Next</button>
    </footer>
  </div>
</dialog>
  `
  );
  const dialog = document.querySelector<HTMLDialogElement>('#parishFeatureGuide');
  if (!dialog) return;
  const select = dialog.querySelector<HTMLSelectElement>('#parishFeatureGuideTopic')!;
  const title = dialog.querySelector<HTMLElement>('#parishFeatureGuideStep')!;
  const tools = dialog.querySelector<HTMLElement>('#parishFeatureGuideTools')!;
  const back = dialog.querySelector<HTMLButtonElement>('#parishFeatureGuideBack')!;
  const next = dialog.querySelector<HTMLButtonElement>('#parishFeatureGuideNext')!;
  const steps = topics.flatMap((topic, topicIndex) => topic.tools.map((tool) => ({ tool, topicIndex })));
  let step = 0;
  let opener: HTMLElement | null = null;
  let highlights: HTMLElement[] = [];

  select.replaceChildren(...steps.map(({ tool }, index) => new Option(tool.name, String(index))));
  function clearHighlights() {
    for (const target of highlights) target.removeAttribute('data-feature-guide-highlight');
    highlights = [];
  }

  function showStep(focus = false) {
    const { tool, topicIndex } = steps[step];
    select.value = String(step);
    title.textContent = tool.name;
    dialog!.querySelector('[data-guide-topic]')!.textContent = topics[topicIndex].name;
    back.disabled = step === 0;
    next.textContent = step === steps.length - 1 ? 'Done' : 'Next';

    clearHighlights();
    const desktop = document.getElementById('nav-' + tool.tab);
    const mobile = document.querySelector<HTMLElement>('[data-nav-tab="' + tool.tab + '"]');
    const shortcut = document.querySelector<HTMLElement>('[data-section-shortcut="' + tool.tab + '"]');
    highlights = [desktop, mobile, shortcut].filter((target): target is HTMLElement =>
      Boolean(target && !target.hidden)
    );
    for (const target of highlights) {
      target.setAttribute('data-feature-guide-highlight', '');
      if (target.matches('.sidebar-nav-item, .mobile-tab-link') && target.getClientRects().length)
        target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    const description = document.createElement('p');
    const startingPoint = document.createElement('p');
    const label = document.createElement('strong');
    description.textContent = tool.description;
    startingPoint.className = 'parish-feature-guide-first-step';
    label.textContent = 'Start here ';
    startingPoint.append(label, tool.firstStep);
    tools.replaceChildren(description, startingPoint);
    if (highlights.length) {
      const link = document.createElement('button');
      link.type = 'button';
      link.className = 'btn btn-ghost btn-sm';
      const gated = desktop?.classList.contains('sidebar-nav-item--gated');
      link.textContent = (gated ? 'Explore ' : 'Open ') + tool.name;
      link.addEventListener('click', async () => {
        opener = null;
        dialog!.close();
        await switchTab(tool.tab);
        if (!tool.destination || activeTab !== tool.tab) return;
        const destination = document.getElementById(tool.destination);
        if (destination instanceof HTMLDetailsElement) {
          destination.open = true;
          destination.querySelector('summary')?.focus();
          destination.scrollIntoView({ block: 'start' });
        }
      });
      tools.append(link);
    }
    if (focus) title.focus();
  }

  document.querySelectorAll<HTMLButtonElement>('[data-open-feature-guide]').forEach((button) => {
    button.addEventListener('click', () => {
      opener = button;
      showStep();
      dialog.showModal();
      title.focus();
    });
  });
  select.addEventListener('change', () => {
    step = Number(select.value);
    showStep();
  });
  back.addEventListener('click', () => {
    step -= 1;
    showStep(true);
  });
  next.addEventListener('click', () => {
    if (step === steps.length - 1) {
      dialog.close();
      return;
    }
    step += 1;
    showStep(true);
  });
  dialog.addEventListener('close', () => {
    clearHighlights();
    opener?.focus();
  });
})();
