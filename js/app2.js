
    // ==========================================
    // 站點分區與熱度排序單一資料來源（已納入路線維持動線順排 ＋ 候選清單依票數與最新投票時間降冪）
    // ==========================================
    function getSpotVotesCount(spot) {
      if (!spot) return 0;
      if (spot.voters && typeof spot.voters === 'object' && !Array.isArray(spot.voters)) {
        return Object.values(spot.voters).filter(Boolean).length;
      }
      return typeof spot.votes === 'number' ? spot.votes : 0;
    }

    function getOrderedSpots() {
      const spots = Array.isArray(state.spots) ? state.spots : [];
      const included = [];
      const candidates = [];
      spots.forEach((spot, rawIdx) => {
        if (!spot) return;
        if (spot.checked) {
          included.push({ spot, rawIdx });
        } else {
          candidates.push({ spot, rawIdx });
        }
      });
      candidates.sort((a, b) => {
        const voteDiff = getSpotVotesCount(b.spot) - getSpotVotesCount(a.spot);
        if (voteDiff !== 0) return voteDiff;
        const timeA = Number(a.spot.lastVotedAt) || Number(a.spot.createdAt) || 0;
        const timeB = Number(b.spot.lastVotedAt) || Number(b.spot.createdAt) || 0;
        if (timeB !== timeA) return timeB - timeA;
        return a.rawIdx - b.rawIdx;
      });
      return [
        ...included.map(x => x.spot),
        ...candidates.map(x => x.spot)
      ];
    }

    function renderSpotList() {
      const listEl = document.getElementById('spotList');
      const countEl = document.getElementById('spotCount');
      const mobileBadgeEl = document.getElementById('mobileSpotCountBadge');
      const emptyHint = document.getElementById('emptySpotHint');
      const summaryBar = document.getElementById('routeDistanceSummaryBar');
      const optimizeBtn = document.getElementById('optimizeRouteBtn');
      const mobileOptimizeBtn = document.getElementById('mobileOptimizeRouteBtn');
      if (!listEl) return;

      if (countEl) countEl.textContent = String(state.spots.length);
      if (mobileBadgeEl) mobileBadgeEl.textContent = String(state.spots.length);

      const canUndoOptimize = Boolean(lastOrderBeforeOptimize && state.spots.length >= 2);
      syncUndoOptimizeBanner(canUndoOptimize, true);

      const orderedSpots = getOrderedSpots();
      const includedSpots = orderedSpots.filter(s => s.checked);
      const candidateSpots = orderedSpots.filter(s => !s.checked);
      const canOptimize = includedSpots.length >= 3;
      if (optimizeBtn) {
        optimizeBtn.disabled = !canOptimize;
        optimizeBtn.className = !canOptimize
          ? 'rb-btn h-9 px-3 rounded-full bg-[var(--bg-recessed)] text-[var(--ink-muted)] border border-transparent text-xs font-semibold cursor-not-allowed flex items-center gap-1.5 shrink-0'
          : 'rb-btn rb-btn-secondary h-9 px-3.5 rounded-full text-[var(--ink-primary)] text-xs font-semibold cursor-pointer flex items-center gap-1.5 shrink-0';
      }
      if (mobileOptimizeBtn) {
        mobileOptimizeBtn.disabled = !canOptimize;
      }

      // 計算已勾選站點的總移動距離與總移動時間（僅含已納入路線）
      let totalKm = 0;
      let totalMinutes = 0;
      let validLegs = 0;
      const nextCheckedSpotById = new Map();
      for (let i = 0; i < includedSpots.length - 1; i++) {
        nextCheckedSpotById.set(includedSpots[i].id, includedSpots[i + 1]);
        const leg = estimateLegTravel(includedSpots[i], includedSpots[i + 1], state.travelMode);
        if (leg) {
          totalKm += leg.estKm;
          totalMinutes += leg.minutes;
          validLegs++;
        }
      }

      if (summaryBar) {
        if (validLegs > 0) {
          const modeLabelMap = { transit: '大眾運輸', walking: '步行', driving: '開車/騎車' };
          const totalTimeText = totalMinutes >= 60
            ? `${Math.floor(totalMinutes / 60)} 小時 ${totalMinutes % 60} 分`
            : `${totalMinutes} 分鐘`;
          summaryBar.innerHTML = `
            <span class="font-semibold text-[var(--ink-primary)] inline-flex items-center gap-1.5">${lucideIcon('route', 'w-3.5 h-3.5 shrink-0 text-[var(--accent-primary)]')}<span>${isMemoryReadOnly() ? `回憶紀錄 · 共 ${includedSpots.length} 站（${modeLabelMap[state.travelMode] || '大眾運輸'}）` : `已勾選 ${includedSpots.length} 站（${modeLabelMap[state.travelMode] || '大眾運輸'}）`}</span></span>
            <span class="font-semibold text-[var(--ink-secondary)] tabular-nums">總距離約 ${totalKm.toFixed(1)} km · 移動約 ${totalTimeText}</span>
          `;
          summaryBar.classList.remove('hidden');
        } else {
          summaryBar.classList.add('hidden');
        }
      }

      if (orderedSpots.length === 0) {
        lastSpotListSignature = '';
        lastSpotContentSignature = '';
        lastRenderedSpotIdSet = new Set();
        listEl.replaceChildren();
        if (emptyHint) emptyHint.classList.remove('hidden');
        updateMobileSheetSummary();
        return;
      }
      if (emptyHint) emptyHint.classList.add('hidden');

      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const preferApple = getNavProvider() === 'apple';
      const sortedIds = orderedSpots.map(s => s.id).sort();
      const currentSpotIdSetSig = sortedIds.join('|');
      const currentContentSignature = sortedIds.map((id) => {
        const s = state.spots.find(x => x.id === id);
        if (!s) return id;
        return `${s.id}|${s.name || ''}|${s.category || ''}|${s.note || ''}|${s.rating || ''}|${s.priceLevel || ''}|${s.address || ''}|${s.coords || ''}|${(s.comments || []).length}|${s.weeklyHours ? Object.values(s.weeklyHours).join(',') : ''}`;
      }).join('||') + `::${state.plannedDate || ''}::${preferApple ? 'a' : 'g'}`;

      const modeShortMap = { transit: '大眾運輸', walking: '步行', driving: '開車' };
      const activeModeShort = modeShortMap[state.travelMode] || '大眾運輸';

      const existingRowMap = new Map();
      listEl.querySelectorAll(':scope > [data-spot-id]').forEach((rowEl) => {
        const id = rowEl.getAttribute('data-spot-id');
        if (id) existingRowMap.set(id, rowEl);
      });

      const canReuseDomInPlace =
        currentSpotIdSetSig === lastSpotListSignature &&
        currentContentSignature === lastSpotContentSignature &&
        existingRowMap.size === orderedSpots.length;

      // 輔助：維護候選區輕量分隔標頭
      const syncCandidateDivider = () => {
        let dividerEl = document.getElementById('candidateSectionDivider');
        if (candidateSpots.length === 0) {
          if (dividerEl && dividerEl.parentNode) dividerEl.remove();
          return null;
        }
        if (!dividerEl) {
          dividerEl = document.createElement('div');
          dividerEl.id = 'candidateSectionDivider';
          dividerEl.setAttribute('data-candidate-divider', 'true');
        }
        dividerEl.className = `rb-candidate-divider${includedSpots.length === 0 ? ' is-first-section' : ''}`;
        dividerEl.textContent = `候選地點（${candidateSpots.length}）· 依想去熱度排序`;
        return dividerEl;
      };

      // 原地修補＋原地重排模式（絕不銷毀既有卡片 DOM，100% 保留 WAAPI 開關與 GPU FLIP 滑動重排）
      if (canReuseDomInPlace) {
        const flipCapture = pendingFlipReorder && pendingFlipReorder.spotRects && pendingFlipReorder.spotRects.size > 0
          ? pendingFlipReorder
          : null;
        const firstTopMap = new Map();
        if (flipCapture) {
          flipCapture.spotRects.forEach((rect, id) => firstTopMap.set(id, rect.top));
        } else {
          existingRowMap.forEach((rowEl, id) => firstTopMap.set(id, rowEl.getBoundingClientRect().top));
        }
        const flipMovedId = flipCapture ? flipCapture.movedSpotId : null;
        const flipDirection = flipCapture ? flipCapture.direction : 0;

        const includedCount = includedSpots.length;
        const candidateCount = candidateSpots.length;
        let incIdx = 0;
        let candIdx = 0;

        // 依 getOrderedSpots() 順序原地修補每張卡片屬性並重新掛載至對應分區
        const dividerEl = syncCandidateDivider();
        let dividerInserted = false;

        orderedSpots.forEach((spot) => {
          const rowEl = existingRowMap.get(spot.id);
          if (!rowEl) return;
          const isIncluded = Boolean(spot.checked);
          const isSelected = spot.id === state.selectedId;
          const voteInfo = getSpotVoteInfo(spot);

          let curIncIdx = -1;
          let curCandIdx = -1;
          if (isIncluded) {
            curIncIdx = incIdx++;
          } else {
            if (!dividerInserted && dividerEl) {
              listEl.appendChild(dividerEl);
              dividerInserted = true;
            }
            curCandIdx = candIdx++;
          }

          rowEl.classList.toggle('rb-spot-row-candidate', !isIncluded);
          rowEl.classList.toggle('is-last-candidate', !isIncluded && curCandIdx === candidateCount - 1);
          rowEl.setAttribute('data-spot-section', isIncluded ? 'included' : 'candidate');

          const cardEl = rowEl.querySelector('.rb-spot-card');
          if (cardEl) {
            cardEl.classList.toggle('is-selected', isSelected);
            cardEl.classList.toggle('is-candidate', !isIncluded);
          }

          const badgeEl = rowEl.querySelector('[data-spot-order-badge]');
          if (badgeEl) {
            badgeEl.textContent = isIncluded ? `#${curIncIdx + 1}` : '候選';
            badgeEl.className = `inline-flex items-center justify-center px-2 py-0.5 rounded-[7px] text-[11px] font-bold shrink-0 tabular-nums leading-none ${
              isIncluded
                ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]'
                : (isSelected ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]' : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]')
            }`;
          }

          const cbWrap = rowEl.querySelector('.rb-checkbox-wrap');
          const cbInput = rowEl.querySelector('input.rb-spot-checkbox');
          if (cbInput) cbInput.checked = isIncluded;
          if (cbWrap) cbWrap.classList.toggle('is-checked', isIncluded);

          const dragGrip = rowEl.querySelector('[data-drag-grip]');
          if (dragGrip) {
            dragGrip.classList.toggle('hidden', !(isIncluded && includedCount >= 2));
          }

          const voteBtn = rowEl.querySelector('[data-card-vote-btn]');
          if (voteBtn) {
            const hasAnyVote = voteInfo.count > 0;
            voteBtn.classList.toggle('rb-vote-pill-liked', voteInfo.hasVoted);
            voteBtn.classList.toggle('rb-vote-pill-idle', !voteInfo.hasVoted);
            voteBtn.setAttribute('aria-pressed', voteInfo.hasVoted ? 'true' : 'false');
            voteBtn.title = voteInfo.voterNames.length > 0
              ? `已投票：${voteInfo.voterNames.join('、')}`
              : '點擊投下想去票';
            const heartSvg = voteBtn.querySelector('.rb-toggle-svg');
            const heartPath = voteBtn.querySelector('.rb-heart-path');
            if (heartSvg) {
              heartSvg.classList.toggle('text-[var(--accent-primary)]', hasAnyVote);
              heartSvg.classList.toggle('text-[var(--ink-secondary)]', !hasAnyVote);
            }
            if (heartPath) {
              heartPath.setAttribute('fill', hasAnyVote ? 'currentColor' : 'none');
            }
            const namesSpan = voteBtn.querySelector('[data-card-vote-names]');
            if (namesSpan) {
              namesSpan.innerHTML = renderCardVoteLabelHtml(voteInfo);
              namesSpan.classList.remove('hidden');
            }
          }

          // 固定 44px 站間銜接槽：僅於已納入路線之相鄰兩卡間顯示；候選區與最後一站隱藏
          const showSlot = isIncluded && curIncIdx < includedCount - 1;
          const slotEl = rowEl.querySelector('.route-connector-slot');
          if (slotEl) {
            slotEl.classList.toggle('hidden', !showSlot);
            const payload = showSlot
              ? buildConnectorLegPayload(spot, nextCheckedSpotById, activeModeShort)
              : { active: false, fromId: '', toId: '', sig: '', html: '' };
            const pillBtn = slotEl.querySelector('.connector-pill');
            const pillInner = slotEl.querySelector('.connector-pill-inner');
            const wasActive = slotEl.classList.contains('is-active');
            if (payload.active) {
              if (pillBtn) {
                pillBtn.setAttribute('data-leg-from', payload.fromId);
                pillBtn.setAttribute('data-leg-to', payload.toId);
                pillBtn.tabIndex = 0;
                pillBtn.setAttribute('aria-hidden', 'false');
              }
              if (pillInner) {
                const prevSig = pillInner.dataset.legSig || '';
                if (prevSig !== payload.sig) {
                  pillInner.innerHTML = payload.html;
                  pillInner.dataset.legSig = payload.sig;
                  if (wasActive && prevSig && typeof pillInner.animate === 'function') {
                    pillInner.getAnimations().forEach(a => a.cancel());
                    pillInner.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 220, easing: 'cubic-bezier(0.19, 1, 0.22, 1)' });
                  }
                }
              }
              slotEl.classList.add('is-active');
            } else {
              slotEl.classList.remove('is-active');
              if (pillBtn) {
                pillBtn.tabIndex = -1;
                pillBtn.setAttribute('aria-hidden', 'true');
              }
            }
          }

          listEl.appendChild(rowEl);
        });

        // GPU WAAPI FLIP：委派至 js/vrr-physics.js 統一執行 380ms 零重建流體換位
        runFlipTransition(existingRowMap, firstTopMap, {
          primaryId: flipMovedId,
          direction: flipDirection
        });
        pendingFlipReorder = null;
        updateMobileSheetSummary();
        return;
      }

      const isInitialListRender = lastRenderedSpotIdSet.size === 0;
      const prevSpotIds = lastRenderedSpotIdSet;
      const isFlipReorder = Boolean(pendingFlipReorder && pendingFlipReorder.spotRects && pendingFlipReorder.spotRects.size > 0);
      lastSpotListSignature = currentSpotIdSetSig;
      lastSpotContentSignature = currentContentSignature;
      lastRenderedSpotIdSet = new Set(orderedSpots.map(s => s.id));

      const includedCount = includedSpots.length;
      const candidateCount = candidateSpots.length;
      let incCounter = 0;
      let candCounter = 0;
      let dividerEmitted = false;

      listEl.innerHTML = orderedSpots.map((spot, displayIdx) => {
        const metaFresh = isSpotMetaFresh(spot);
        if (!parseCoordPair(spot.coords)) {
          geocodeSpotInBackground(spot);
        } else if (!spot.address && !metaFresh) {
          enrichSpotAddressFromCoordsInBackground(spot);
        }
        const dayHours = getSpotHoursForPlannedDate(spot);
        const needsStoreMeta = !spot.address || (!spot.rating && !spot.phone && !spot.priceLevel);
        if (!metaFresh && (!dayHours || getCoordTrustRank(spot.coordSource) < 4 || needsStoreMeta)) {
          fetchOpeningHoursInBackground(spot);
        }

        const isIncluded = Boolean(spot.checked);
        const isSelected = spot.id === state.selectedId;
        const curIncIdx = isIncluded ? incCounter++ : -1;
        const curCandIdx = !isIncluded ? candCounter++ : -1;
        let dividerHtml = '';
        if (!isIncluded && !dividerEmitted) {
          dividerEmitted = true;
          dividerHtml = `<div id="candidateSectionDivider" data-candidate-divider="true" class="rb-candidate-divider${includedCount === 0 ? ' is-first-section' : ''}">候選地點（${candidateCount}）· 依想去熱度排序</div>`;
        }

        const voteInfo = getSpotVoteInfo(spot);
        const voteTooltip = voteInfo.voterNames.length > 0
          ? `已投票：${voteInfo.voterNames.join('、')}`
          : '點擊投下想去票';
        const isLoadingHours = !dayHours && hoursFetchingInFlight.has(spot.id);

        const metaParts = [];
        const formattedHours = formatSpotHoursDisplay(dayHours);
        if (dayHours) {
          if (formattedHours.isClosed) {
            metaParts.push(`<span class="inline-flex items-center gap-1.5 text-red-600 font-semibold"><span class="rb-hours-dot is-closed" aria-hidden="true"></span><span>${escapeHtml(formattedHours.text)}</span></span>`);
          } else {
            metaParts.push(`<span class="inline-flex items-center gap-1.5 text-[var(--ink-l3)] font-medium"><span class="rb-hours-dot is-open" aria-hidden="true"></span><span>${escapeHtml(formattedHours.text)}</span></span>`);
          }
        } else if (isLoadingHours) {
          metaParts.push(`<span class="inline-flex items-center gap-1.5 text-[var(--ink-l4)]"><span class="rb-hours-dot is-unknown" aria-hidden="true"></span><span>讀取營業時間...</span></span>`);
        } else {
          metaParts.push(`<span class="inline-flex items-center gap-1.5 text-[var(--ink-l4)]"><span class="rb-hours-dot is-unknown" aria-hidden="true"></span><span>未提供時段</span></span>`);
        }

        if (spot.rating) {
          metaParts.push(`<span class="inline-flex items-center gap-0.5 font-semibold text-[var(--status-warn)]">${renderIcon('star-filled', 'w-3 h-3')}<span>${escapeHtml(spot.rating)}</span></span>`);
        }
        const compactPrice = formatPriceDisplay(spot, 'compact');
        if (compactPrice) {
          metaParts.push(`<span class="text-[var(--ink-secondary)] font-medium">${escapeHtml(compactPrice)}</span>`);
        }
        const district = extractTaiwanDistrict(spot.address || '');
        if (district) {
          metaParts.push(`<span class="text-[var(--ink-secondary)]">${escapeHtml(district)}</span>`);
        }
        const commentCount = Array.isArray(spot.comments) ? spot.comments.length : 0;
        if (commentCount > 0) {
          metaParts.push(`<span class="inline-flex items-center gap-0.5 text-[var(--ink-secondary)]">${lucideIcon('message-circle', 'w-3 h-3 shrink-0')}<span>${commentCount}</span></span>`);
        }
        // 每項自帶「前置分隔點」（CSS ::before），換行後行首項目的分隔點被容器 overflow 裁掉，徹底根除行尾懸空圓點
        const inlineMetaHtml = metaParts.map((part) => `<span class="rb-meta-item">${part}</span>`).join('');
        const cleanCategoryText = normalizeSpotCategoryLabel(stripUiEmoji(spot.category || '景點玩樂'));

        // 固定 44px 站間銜接槽（常駐於 DOM 方便原地切換，僅於已納入路線之非最後一站顯示）
        const showSlot = isIncluded && curIncIdx < includedCount - 1;
        const legPayload = showSlot
          ? buildConnectorLegPayload(spot, nextCheckedSpotById, activeModeShort)
          : { active: false, fromId: '', toId: '', sig: '', html: '' };
        const connectorSlotHtml = `
          <div class="route-connector-slot ${legPayload.active ? 'is-active' : ''} ${showSlot ? '' : 'hidden'}" data-connector-after="${spot.id}">
            <span class="connector-line" aria-hidden="true"></span>
            <button type="button" onclick="handleConnectorPillClick(this)"
              data-leg-from="${legPayload.fromId}" data-leg-to="${legPayload.toId}"
              tabindex="${legPayload.active ? '0' : '-1'}"
              aria-hidden="${legPayload.active ? 'false' : 'true'}"
              title="點擊開啟地圖查看此段路線"
              class="connector-pill rb-btn rb-leg-pill">
              <span class="connector-pill-inner" data-leg-sig="${escapeHtml(legPayload.sig)}">${legPayload.html}</span>
            </button>
          </div>
        `;

        const isNewlyAddedCard = !isFlipReorder && (isInitialListRender || !prevSpotIds.has(spot.id));
        const enterCls = isNewlyAddedCard ? 'rb-card-enter' : '';
        const staggerIdx = isInitialListRender ? Math.min(displayIdx, 6) : 0;
        const rowCandidateCls = !isIncluded
          ? `rb-spot-row-candidate${curCandIdx === candidateCount - 1 ? ' is-last-candidate' : ''}`
          : '';
        return `${dividerHtml}
          <div data-spot-id="${spot.id}" data-spot-section="${isIncluded ? 'included' : 'candidate'}" class="flex flex-col ${rowCandidateCls} ${enterCls}" style="--stagger-index:${staggerIdx}">
            <div onclick="handleSpotCardTap('${spot.id}')"
              class="rb-spot-card rb-spotlight group cursor-pointer ${isSelected ? 'is-selected' : ''} ${!isIncluded ? 'is-candidate' : ''}">
              <div class="rb-card-top-row flex items-start gap-2.5">
                <span class="rb-card-fold-hide rb-checkbox-wrap mt-[3px] ${isIncluded ? 'is-checked' : ''}" data-ripple-tone="ok">
                  <span class="rb-toggle-ripple" aria-hidden="true"></span>
                  <input type="checkbox" ${isIncluded ? 'checked' : ''}
                    onclick="event.stopPropagation(); toggleSpotCheck('${spot.id}')"
                    title="勾選納入多點串聯路線"
                    class="rb-spot-checkbox" />
                  <svg class="rb-cb-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path class="rb-check-tick" d="m6.5 12.4 3.6 3.6 7.4-7.8" />
                  </svg>
                </span>

                <div class="flex-1 min-w-0">
                  <div class="flex items-start gap-1.5">
                    <span data-spot-order-badge class="mt-[2px] inline-flex items-center justify-center px-2 py-0.5 rounded-[7px] text-[11px] font-bold shrink-0 tabular-nums leading-none ${
                      isIncluded || isSelected
                        ? 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)]'
                        : 'bg-[var(--bg-recessed)] text-[var(--ink-muted)]'
                    }">${isIncluded ? `#${curIncIdx + 1}` : '候選'}</span>
                    <h3 class="rb-card-title text-[15.5px] break-words flex-1 min-w-[90px]" title="${escapeHtml(spot.name)}">
                      ${escapeHtml(smartShortSpotName(spot.name))}
                    </h3>
                    <span class="rb-card-fold-hide rb-card-cat-chip mt-[1px] px-2.5 py-0.5 text-[11px] font-semibold shrink-0 leading-snug">
                      ${escapeHtml(cleanCategoryText)}
                    </span>
                  </div>

                  <div class="rb-card-fold-hide rb-card-meta-wrap mt-1.5 text-[12px] leading-snug tabular-nums">
                    <div class="rb-card-meta">${inlineMetaHtml}</div>
                  </div>

                  ${spot.note && spot.note.trim() !== '一起去探索這個地方吧！' ? `<p class="rb-card-fold-hide text-[12px] text-[var(--ink-muted)] mt-1.5 leading-relaxed line-clamp-1">${escapeHtml(spot.note)}</p>` : ''}
                </div>

                <button type="button" data-drag-grip="${spot.id}"
                  onclick="event.stopPropagation()"
                  aria-label="按住拖曳調整「${escapeHtml(spot.name)}」順序"
                  title="按住拖曳排序"
                  class="rb-drag-handle self-center ${(!isIncluded || includedCount < 2) ? 'hidden' : ''}">
                  ${renderIcon('grip', 'w-4 h-4 shrink-0 pointer-events-none')}
                </button>
              </div>

              <div class="rb-card-fold-hide flex items-center justify-between gap-2 mt-2.5 pt-2 pl-[28px] border-t border-[var(--border-hairline)]">
                <div class="flex items-center gap-1.5 min-w-0 flex-nowrap">
                  <button type="button" data-card-vote-btn onclick="event.stopPropagation(); toggleVote('${spot.id}')"
                    aria-pressed="${voteInfo.hasVoted ? 'true' : 'false'}"
                    title="${escapeHtml(voteTooltip)}"
                    class="rb-btn rb-toggle-btn h-7 px-2.5 rounded-[10px] text-[11.5px] font-semibold cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
                      voteInfo.hasVoted ? 'rb-vote-pill-liked' : 'rb-vote-pill-idle'
                    }">
                    <span class="rb-toggle-icon-wrap" data-ripple-tone="accent">
                      <span class="rb-toggle-ripple" aria-hidden="true"></span>
                      <svg class="rb-toggle-svg w-3.5 h-3.5 shrink-0 ${voteInfo.count > 0 ? 'text-[var(--accent-primary)]' : 'text-[var(--ink-secondary)]'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                        <path class="rb-heart-path" fill="${voteInfo.count > 0 ? 'currentColor' : 'none'}" d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />
                      </svg>
                    </span>
                    <span data-card-vote-names class="inline-flex items-center whitespace-nowrap font-semibold opacity-95">${renderCardVoteLabelHtml(voteInfo)}</span>
                  </button>
                </div>

                <div class="flex items-center gap-1 flex-nowrap shrink-0">
                  <button type="button" onclick="event.stopPropagation(); openSpotActionMenu(event, '${spot.id}', 'card')"
                    aria-haspopup="menu" aria-expanded="false"
                    aria-label="「${escapeHtml(spot.name)}」更多操作"
                    title="編輯或刪除此地點"
                    class="rb-btn rb-ghost-icon-btn rb-edit-only-tool w-7 h-7 cursor-pointer">
                    <svg class="lg-icon w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="1.25" fill="currentColor" /><circle cx="19" cy="12" r="1.25" fill="currentColor" /><circle cx="5" cy="12" r="1.25" fill="currentColor" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
            ${connectorSlotHtml}
          </div>
        `;
      }).join('');

      if (isFlipReorder) {
        playFlipReorder(listEl, '[data-spot-id]', 'data-spot-id', pendingFlipReorder.spotRects, pendingFlipReorder.movedSpotId, '.rb-spot-card', pendingFlipReorder.direction);
        pendingFlipReorder = null;
      }
      updateMobileSheetSummary();
    }

    // 清洗街路地址：剝除「台灣／臺灣」、郵遞區號與行首重複的縣市行政區字樣。
    // 比對一律把「臺」視為「台」（僅用於定位，字元數不變），實際保留原文用字，避免 `臺中市西區…` 因台／臺不一致重複印出
    function cleanStreetAddress(rawAddress, districtText) {
      let s = String(rawAddress || '').trim();
      if (!s) return '';
      const norm = (x) => x.replace(/臺/g, '台');
      let m = norm(s).match(/^(?:台灣)?\s*\d{3,6}\s*/);
      if (m && m[0]) s = s.slice(m[0].length);
      m = norm(s).match(/^台灣\s*/);
      if (m && m[0]) s = s.slice(m[0].length);
      m = norm(s).match(/^\d{3,6}\s*/);
      if (m && m[0]) s = s.slice(m[0].length);
      const d = norm(String(districtText || '').trim());
      if (d) {
        const nm = norm(s);
        if (nm.startsWith(d)) {
          s = s.slice(d.length);
        } else {
          // 區名單獨出現（例：地址為「台中市西區…」但 district 僅取到「西區」）
          const idx = nm.indexOf(d);
          if (idx >= 0 && idx <= 4) s = s.slice(0, idx) + s.slice(idx + d.length);
        }
      }
      s = s.replace(/^[\s,，、-]+/, '').trim();
      return s;
    }

    function renderStoreInfoMicroCard(spot) {
      const card = document.getElementById('storeInfoMicroCard');
      const microTitle = document.getElementById('microCardTitle');
      const precisionBadge = document.getElementById('microCardPrecisionBadge');
      const metaRow = document.getElementById('microCardMetaRow');
      const phoneRow = document.getElementById('microCardPhoneRow');
      const phoneLink = document.getElementById('microCardPhoneLink');
      const dialBtn = document.getElementById('microCardDialBtn');
      const addrRow = document.getElementById('microCardAddressRow');
      const addrText = document.getElementById('microCardAddressText');
      const addrDistrict = document.getElementById('microCardAddressDistrict');
      const footerRow = document.getElementById('microCardFooterRow');
      const hintText = document.getElementById('microCardHintText');
      if (!card || !metaRow || !addrRow || !addrText) return;

      if (microTitle) {
        const spotLabel = smartShortSpotName(spot && spot.name) || '店家資訊摘要';
        if (microTitle.textContent !== spotLabel) microTitle.textContent = spotLabel;
      }
      const precision = getCoordPrecisionBadgeInfo(spot);
      if (precisionBadge) {
        precisionBadge.innerHTML = `${lucideIcon(precision.icon || 'locate-arrow', 'w-3 h-3 shrink-0')}<span>${escapeHtml(precision.text)}</span>`;
        precisionBadge.className = `px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 leading-none inline-flex items-center gap-1 ${precision.cls}`;
      }

      const isFetching = hoursFetchingInFlight.has(spot.id);
      const district = extractTaiwanDistrict(spot.address || '');
      const checkedSpots = state.spots.filter(s => s.checked);
      const checkedPos = checkedSpots.findIndex(s => s.id === spot.id);
      const prevLeg = checkedPos > 0
        ? estimateLegTravel(checkedSpots[checkedPos - 1], spot, state.travelMode)
        : null;

      const hasPriceData = Boolean((spot.priceRange && String(spot.priceRange).trim()) || (spot.priceLevel !== undefined && spot.priceLevel !== null && String(spot.priceLevel).trim() !== ''));
      const priceNormalized = hasPriceData ? formatPriceDisplay(spot, 'detail') : '';

      // Apple Maps 固定指標橫帶：永遠 3 欄（星等｜價位｜動線），無資料以「—」佔位，結構與高度恆定
      const bandSpecs = {
        rating: {
          val: spot.rating ? String(spot.rating) : (isFetching ? '…' : '—'),
          sub: spot.reviewCount ? `${spot.reviewCount} 則評論` : (spot.rating ? 'Google 評分' : (isFetching ? '讀取中' : '—')),
          muted: !spot.rating
        },
        price: {
          val: priceNormalized || '—',
          sub: priceNormalized ? '每人預估' : '依現場為主',
          muted: !priceNormalized
        },
        route: (() => {
          if (!spot.checked) return { val: '候選', sub: '尚未排入', muted: true };
          if (checkedPos === 0) return { val: '第 1 站', sub: '出發起點', muted: false };
          if (prevLeg) return { val: prevLeg.timeText, sub: `距上站 ${prevLeg.distText}`, muted: false };
          return { val: `第 ${checkedPos + 1} 站`, sub: '距離待定位', muted: true };
        })()
      };
      Object.keys(bandSpecs).forEach((key) => {
        const col = metaRow.querySelector(`[data-metric-col="${key}"]`);
        if (!col) return;
        const spec = bandSpecs[key];
        const valEl = col.querySelector('[data-metric-val]');
        const subEl = col.querySelector('[data-metric-sub]');
        if (valEl && valEl.textContent !== spec.val) valEl.textContent = spec.val;
        if (subEl && subEl.textContent !== spec.sub) subEl.textContent = spec.sub;
        col.classList.toggle('is-muted', Boolean(spec.muted));
      });
      // 電話列（第 5 塊光學玻璃磚，撥打鈕柔和降級不搶佔底部黑曜主 CTA）
      const phoneCopyBtn = document.getElementById('microCardCopyPhoneBtn');
      const phoneIconWrap = document.getElementById('microCardPhoneIconWrap');
      if (phoneRow && phoneLink && dialBtn) {
        phoneRow.classList.remove('hidden');
        phoneRow.classList.add('flex');
        if (spot.phone && spot.phone.trim()) {
          const cleanPhone = spot.phone.trim();
          const telHref = `tel:${cleanPhone.replace(/[^\d+]/g, '')}`;
          phoneLink.textContent = cleanPhone;
          phoneLink.href = telHref;
          phoneLink.removeAttribute('aria-disabled');
          phoneLink.tabIndex = 0;
          phoneLink.className = 'block font-bold text-xs sm:text-sm text-[var(--ink-primary)] hover:text-[var(--accent-primary)] hover:underline font-mono tracking-tight truncate mt-1 tabular-nums leading-tight';
          dialBtn.href = telHref;
          dialBtn.removeAttribute('aria-disabled');
          dialBtn.tabIndex = 0;
          dialBtn.className = 'rb-btn rb-dial-soft-btn lg-btn-light-subtle h-8 px-3.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1';
          if (phoneCopyBtn) {
            phoneCopyBtn.disabled = false;
            phoneCopyBtn.className = 'rb-btn rb-btn-secondary h-8 px-3 rounded-full text-[var(--ink-primary)] text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1';
          }
          if (phoneIconWrap) {
            phoneIconWrap.className = 'rb-micro-icon-badge w-9 h-9 rounded-full flex items-center justify-center text-[var(--accent-primary)] shrink-0';
          }
        } else {
          phoneLink.textContent = isFetching ? '電話讀取中...' : '未提供電話';
          phoneLink.removeAttribute('href');
          phoneLink.setAttribute('aria-disabled', 'true');
          phoneLink.tabIndex = -1;
          phoneLink.className = 'block font-medium text-xs sm:text-sm text-[var(--ink-muted)] tracking-tight truncate mt-1 pointer-events-none leading-tight';
          dialBtn.removeAttribute('href');
          dialBtn.setAttribute('aria-disabled', 'true');
          dialBtn.tabIndex = -1;
          dialBtn.className = 'rb-btn rb-dial-soft-btn lg-btn-light-subtle h-8 px-3.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 opacity-40 pointer-events-none';
          if (phoneCopyBtn) {
            phoneCopyBtn.disabled = true;
            phoneCopyBtn.className = 'rb-btn rb-btn-secondary h-8 px-3 rounded-full text-[var(--ink-muted)] text-[11px] font-semibold opacity-45 inline-flex items-center gap-1';
          }
          if (phoneIconWrap) {
            phoneIconWrap.className = 'rb-micro-icon-badge w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink-muted)] shrink-0';
          }
        }
      }

      // 完整地址列：行政區主標題 ＋ 清洗後完整門牌街道副標（取代原本狹窄的所在區域磚）
      const rawAddrFull = String(spot.address || '').trim();
      const streetAddr = cleanStreetAddress(rawAddrFull, district);
      if (addrDistrict) {
        const dText = district || (rawAddrFull ? '所在區域' : '地址待補');
        if (addrDistrict.textContent !== dText) addrDistrict.textContent = dText;
      }
      const addrLine = streetAddr || rawAddrFull || (spot.coords ? '已標記座標，可點擊下方地圖檢視' : '尚未取得地址');
      if (addrText.textContent !== addrLine) addrText.textContent = addrLine;
      addrText.classList.toggle('opacity-60', !rawAddrFull);
      addrRow.classList.remove('hidden');
      addrRow.classList.add('flex');

      // 底部資訊同步／補抓列（常駐等高不隱藏，切換有／無資料站點零高度跳動）
      // 誠實對齊：星等、電話或地址任一缺漏即不亮「已完整同步」，改中性提示並保留右側重新整理鈕
      const statusDot = document.getElementById('microCardStatusDot');
      const refreshBtnLabel = document.getElementById('microCardRefreshBtnLabel');
      if (footerRow && hintText) {
        const missingFields = [];
        if (!spot.rating) missingFields.push('星等');
        if (!rawAddrFull) missingFields.push('地址');
        if (!spot.phone) missingFields.push('電話');

        footerRow.classList.remove('hidden');
        footerRow.classList.add('flex');

        if (missingFields.length > 0) {
          hintText.textContent = isFetching
            ? '正在自動補齊店家資訊...'
            : `尚未取得：${missingFields.join('、')}`;
          if (statusDot) statusDot.className = 'w-2 h-2 rounded-full bg-slate-300 shrink-0';
          if (refreshBtnLabel) refreshBtnLabel.textContent = '自動補抓';
        } else {
          hintText.textContent = isFetching ? '正在更新店家資訊...' : '店家資訊已完整同步';
          if (statusDot) statusDot.className = 'w-2 h-2 rounded-full bg-[var(--status-ok)] shrink-0';
          if (refreshBtnLabel) refreshBtnLabel.textContent = '重新整理';
        }
      }
    }

    function copyCurrentSpotAddress() {
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!spot || !spot.address) {
        showToast('此地點尚未有地址資訊');
        return;
      }
      if (copyTextToClipboard(spot.address)) {
        showToast(`已複製地址：${spot.address}`);
      } else {
        showToast('無法自動複製地址');
      }
    }

    function copyCurrentSpotPhone() {
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!spot || !spot.phone) {
        showToast('此地點尚未有電話資訊');
        return;
      }
      if (copyTextToClipboard(spot.phone)) {
        showToast(`已複製電話：${spot.phone}`);
      } else {
        showToast('無法自動複製電話');
      }
    }

    let detailSwitchExitTimer = null;
    let detailSwitchToken = 0;

    // 詳情即時連動微跟手（柔和水平微位移與輕縮放，零生硬垂直震動）
    function applyDetailDragDepth(dxPx, progress01, isDragging) {
      const animBody = document.getElementById('previewDetailAnimBody');
      if (!animBody) return;
      if (isDragging) {
        if (detailSwitchExitTimer) {
          clearTimeout(detailSwitchExitTimer);
          detailSwitchExitTimer = null;
        }
        if (typeof animBody.getAnimations === 'function') {
          animBody.getAnimations().forEach(a => a.cancel());
        }
        const p = Math.max(0, Math.min(1, Number(progress01) || 0));
        const scale = 1 - 0.015 * p;
        const tx = Math.max(-14, Math.min(14, (Number(dxPx) || 0) * 0.14));
        const op = 1 - 0.18 * p;
        animBody.style.transform = `translate3d(${tx.toFixed(2)}px, 0, 0) scale(${scale.toFixed(4)})`;
        animBody.style.opacity = op.toFixed(3);
      } else {
        animBody.style.transform = 'translate3d(0, 0, 0) scale(1)';
        animBody.style.opacity = '1';
      }
    }

    // 方向性高阻尼滑動置換：舊內容微位移 ±10px 淡出（100ms）→ 新內容反方向 ∓14px + scale(0.985)->1 高阻尼滑入定格（240ms，無彈跳、可即時中斷）
    function playDetailDepthRise(dir, onMidSwap) {
      const animBody = document.getElementById('previewDetailAnimBody');
      // 內容置換任何情況（含 commitPreviewDom 丟錯）都必須讓 #previewDetailAnimBody 回到 opacity 1，絕不卡死在退場 fill: 'forwards' 的 opacity 0
      const runSwap = () => {
        if (typeof onMidSwap === 'function') onMidSwap();
      };
      const wasInExit = Boolean(detailSwitchExitTimer);
      if (detailSwitchExitTimer) {
        clearTimeout(detailSwitchExitTimer);
        detailSwitchExitTimer = null;
      }
      const token = ++detailSwitchToken;

      if (!animBody || typeof animBody.animate !== 'function' || prefersReducedMotion()) {
        try {
          runSwap();
        } finally {
          if (animBody) {
            animBody.style.transform = 'translate3d(0, 0, 0) scale(1)';
            animBody.style.opacity = '1';
          }
        }
        return;
      }

      const sign = dir < 0 ? -1 : 1;
      animBody.getAnimations().forEach(a => a.cancel());

      const playEnter = () => {
        if (token !== detailSwitchToken) return;
        animBody.style.transform = 'translate3d(0, 0, 0) scale(1)';
        animBody.style.opacity = '1';
        animBody.animate(
          [
            { transform: `translate3d(${sign * 14}px, 0, 0) scale(0.985)`, opacity: 0 },
            { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }
          ],
          { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
        );
      };

      // 連續快速切換時立即中斷前段退場並銜接最新目標的高阻尼進場，絕不堆疊延遲
      if (wasInExit || typeof onMidSwap !== 'function') {
        try {
          runSwap();
        } finally {
          playEnter();
        }
        return;
      }

      animBody.animate(
        [
          { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
          { transform: `translate3d(${-sign * 10}px, 0, 0) scale(0.992)`, opacity: 0 }
        ],
        { duration: 100, easing: 'cubic-bezier(0.32, 0, 0.67, 0)', fill: 'forwards' }
      );
      detailSwitchExitTimer = setTimeout(() => {
        detailSwitchExitTimer = null;
        if (token !== detailSwitchToken) return;
        try {
          runSwap();
        } finally {
          animBody.getAnimations().forEach(a => a.cancel());
          playEnter();
          // 保險：進場動畫未接手（token 已被新一輪取代）時，仍強制清除退場殘留的 opacity 0
          if (token !== detailSwitchToken) {
            animBody.style.transform = 'translate3d(0, 0, 0) scale(1)';
            animBody.style.opacity = '1';
          }
        }
      }, 100);
    }

    function renderPreview(options) {
      const opts = options || {};
      const emptyEl = document.getElementById('previewEmpty');
      const contentEl = document.getElementById('previewContent');
      const mobileDetailEmptyEl = document.getElementById('mobileDetailEmptyPlaceholder');
      const detailScrollEl = document.getElementById('spotDetailContent');
      const spot = state.spots.find(s => s.id === state.selectedId) || state.spots[0] || null;

      if (!spot) {
        lastRenderedDetailSpotId = null;
        if (detailCarousel) detailCarousel.sync([], null, false);
        if (emptyEl) {
          emptyEl.classList.remove('hidden');
          emptyEl.classList.add('flex');
        }
        if (contentEl) contentEl.classList.add('hidden');
        if (mobileDetailEmptyEl) mobileDetailEmptyEl.classList.remove('hidden');
        if (detailScrollEl && isMobileSheetViewport()) detailScrollEl.classList.add('hidden');
        if (isMobileSheetViewport()) {
          if (getMobileExpandedPane() === 'detail') setMobileExpandedPane('list', true);
          renderInteractiveMap();
        }
        return;
      }

      if (state.selectedId !== spot.id) {
        state.selectedId = spot.id;
        previewWeeklyDrawerOpen = false;
      }

      if (emptyEl) {
        emptyEl.classList.add('hidden');
        emptyEl.classList.remove('flex');
      }
      if (contentEl) contentEl.classList.remove('hidden');
      if (mobileDetailEmptyEl) mobileDetailEmptyEl.classList.add('hidden');
      if (detailScrollEl) detailScrollEl.classList.remove('hidden');

      const spotIndex = state.spots.findIndex(s => s.id === spot.id);
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const spotChanged = lastRenderedDetailSpotId !== null && lastRenderedDetailSpotId !== spot.id;
      lastRenderedDetailSpotId = spot.id;

      if (!opts.skipCarouselSync && detailCarousel) detailCarousel.sync(getOrderedSpots(), spot.id, Boolean(opts.smoothRail || spotChanged));

      const detailAnimBody = document.getElementById('previewDetailAnimBody');
      const shouldAnimateSwap = Boolean(
        detailAnimBody
        && opts.animateContent !== false
        && (opts.animateContent || spotChanged)
      );

      const commitPreviewDom = () => {
      // 原地修補「想去」與「已納入」雙開關按鈕狀態（絕不重寫 innerHTML，確保 WAAPI 動畫完整播放不被中斷）
      const voteBtn = document.getElementById('menuVoteBtn');
      const voteSvg = document.getElementById('menuVoteSvg');
      const voteHeartPath = document.getElementById('menuVoteHeartPath');
      const voteLabel = document.getElementById('menuVoteLabel');
      const voteVotersInline = document.getElementById('menuVoteVotersInline');
      const voteInfo = getSpotVoteInfo(spot);
      if (voteBtn) {
        const hasAnyVote = voteInfo.count > 0;
        const chips = voteInfo.voterChips || [];
        voteBtn.classList.toggle('rb-vote-pill-liked', voteInfo.hasVoted);
        voteBtn.classList.toggle('is-tinted-coral', voteInfo.hasVoted);
        voteBtn.classList.toggle('lg-btn-tint-coral', voteInfo.hasVoted);
        voteBtn.classList.toggle('rb-toggle-off', !voteInfo.hasVoted);
        voteBtn.setAttribute('aria-pressed', voteInfo.hasVoted ? 'true' : 'false');
        voteBtn.title = voteInfo.voterNames.length > 0
          ? `已投票成員：${voteInfo.voterNames.join('、')}`
          : '點擊投下想去票';
        if (voteSvg) {
          voteSvg.classList.toggle('text-[var(--accent-primary)]', hasAnyVote);
          voteSvg.classList.toggle('text-[var(--ink-secondary)]', !hasAnyVote);
        }
        if (voteHeartPath) {
          voteHeartPath.setAttribute('fill', hasAnyVote ? 'currentColor' : 'none');
        }
        // 左側文案永久鎖死「想去」零位移；旅伴姓名／雙方色點只在右側獨立槽顯示，內容變動時接上票數滾輪動畫
        if (voteLabel) {
          if (voteLabel.textContent !== '想去') voteLabel.textContent = '想去';
        }
        if (voteVotersInline) {
          const nextVoterKey = chips.length === 0
            ? ''
            : (chips.length === 1 ? `1:${chips[0].name}` : `${chips.length}:both`);
          if (voteVotersInline.dataset.voterKey !== nextVoterKey) {
            const sameSpotAsLast = voteVotersInline.dataset.spotId === spot.id;
            const prevCount = Number(voteVotersInline.dataset.chipCount || 0);
            if (chips.length === 1) {
              const c = chips[0];
              voteVotersInline.innerHTML = `<span class="rb-voter-chip whitespace-nowrap opacity-90"><span class="rb-voter-chip-dot" style="background:${c.colorHex}" aria-hidden="true"></span><span class="rb-card-voter-name">${escapeHtml(c.name)}</span></span>`;
            } else if (chips.length >= 2) {
              voteVotersInline.innerHTML = `<span class="rb-voter-chip whitespace-nowrap opacity-90"><span class="inline-flex items-center gap-0.5" aria-hidden="true"><span class="rb-voter-chip-dot" style="background:${chips[0].colorHex}"></span><span class="rb-voter-chip-dot" style="background:${chips[1].colorHex}"></span></span><span>雙方</span></span>`;
            } else {
              voteVotersInline.replaceChildren();
            }
            voteVotersInline.dataset.voterKey = nextVoterKey;
            voteVotersInline.dataset.chipCount = String(chips.length);
            if (sameSpotAsLast && chips.length !== prevCount) {
              animateVoteCountOdometer(voteVotersInline, chips.length - prevCount);
            }
          }
          voteVotersInline.dataset.spotId = spot.id;
        }
      }

      const checkBtn = document.getElementById('menuCheckBtn');
      const checkSvg = document.getElementById('menuCheckSvg');
      const checkCircle = document.getElementById('menuCheckCircle');
      const checkTick = document.getElementById('menuCheckTick');
      const checkLabel = document.getElementById('menuCheckLabel');
      if (checkBtn) {
        checkBtn.classList.toggle('rb-check-pill-active', Boolean(spot.checked));
        checkBtn.classList.toggle('is-tinted-emerald', Boolean(spot.checked));
        checkBtn.classList.toggle('lg-btn-tint-emerald', Boolean(spot.checked));
        checkBtn.classList.toggle('rb-toggle-off', !spot.checked);
        checkBtn.setAttribute('aria-pressed', spot.checked ? 'true' : 'false');
        if (checkSvg) {
          checkSvg.classList.toggle('text-[var(--status-ok)]', Boolean(spot.checked));
          checkSvg.classList.toggle('text-[var(--ink-secondary)]', !spot.checked);
        }
        if (checkCircle) {
          checkCircle.setAttribute('fill', spot.checked ? 'currentColor' : 'none');
          checkCircle.setAttribute('stroke', spot.checked ? 'none' : 'currentColor');
        }
        if (checkTick) {
          checkTick.setAttribute('opacity', spot.checked ? '1' : '0');
        }
        if (checkLabel) {
          checkLabel.textContent = spot.checked ? '已排入路線' : '加入路線';
        }
      }

      const extLink = document.getElementById('previewExternalLink');
      const appleLink = document.getElementById('previewAppleLink');
      const preferApple = getNavProvider() === 'apple';
      const heroCls = 'rb-btn rb-nav-link-hero lg-btn-dark h-10 px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap';
      const mutedCls = 'rb-btn rb-nav-link-muted lg-btn-light-primary h-10 px-3.5 rounded-full text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap';
      if (extLink) {
        extLink.href = buildGoogleMapsSpotUrl(spot);
        extLink.className = preferApple ? mutedCls : heroCls;
      }
      if (appleLink) {
        appleLink.href = buildAppleMapsSpotUrl(spot);
        appleLink.className = preferApple ? heroCls : mutedCls;
      }
      const catEl = document.getElementById('previewCategory');
      const hoursEl = document.getElementById('previewOpeningHours');
      const noteEl = document.getElementById('previewNote');

      if (catEl) {
        const cleanCat = normalizeSpotCategoryLabel(stripUiEmoji(spot.category || '景點玩樂'));
        catEl.className = 'rb-tint-category px-2.5 py-1 text-[11px] sm:text-xs font-semibold leading-none inline-flex items-center gap-1';
        catEl.innerHTML = `${lucideIcon('tag', 'w-3 h-3 shrink-0 text-[#D96B7E]')}<span>${escapeHtml(cleanCat)}</span>`;
      }
      if (noteEl) {
        const cleanNote = String(spot.note || '').trim();
        if (cleanNote && cleanNote !== '一起去探索這個地方吧！') {
          noteEl.textContent = cleanNote;
          noteEl.classList.remove('hidden');
        } else {
          noteEl.textContent = '';
          noteEl.classList.add('hidden');
        }
      }
      const metaNoteGroup = document.getElementById('previewMetaNoteGroup');
      if (metaNoteGroup) {
        const hasVisibleNote = noteEl && !noteEl.classList.contains('hidden');
        metaNoteGroup.classList.toggle('hidden', !hasVisibleNote);
      }

      const hasWeekly = spot.weeklyHours && [0, 1, 2, 3, 4, 5, 6].some(d => Boolean(readWeeklyDayValue(spot.weeklyHours, d)));
      if (hoursEl) {
        const dayHours = getSpotHoursForPlannedDate(spot);
        const formattedHours = formatSpotHoursDisplay(dayHours);
        const caretSvg = hasWeekly
          ? lucideIcon(previewWeeklyDrawerOpen ? 'chevron-up' : 'chevron-down', 'w-3 h-3 shrink-0 opacity-75')
          : '';
        if (dayHours) {
          if (formattedHours.isClosed) {
            hoursEl.innerHTML = `${lucideIcon('alert-triangle', 'w-3.5 h-3.5 shrink-0')}<span class="rb-hours-text-fade">${escapeHtml(formattedHours.text)}</span>${caretSvg}`;
            hoursEl.className = 'rb-btn rb-tint-coral px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap tabular-nums';
          } else {
            hoursEl.innerHTML = `${lucideIcon('clock', 'w-3.5 h-3.5 shrink-0')}<span class="rb-hours-text-fade">${escapeHtml(formattedHours.text)}</span>${caretSvg}`;
            hoursEl.className = 'rb-btn rb-tint-amber px-2.5 py-1 rounded-full text-xs font-semibold cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap tabular-nums';
          }
        } else if (hoursFetchingInFlight.has(spot.id)) {
          hoursEl.innerHTML = `${lucideIcon('clock', 'w-3.5 h-3.5 shrink-0 text-[var(--ink-l3)]')}<span class="rb-hours-text-fade">營業時間讀取中...</span>`;
          hoursEl.className = 'rb-btn rb-skeleton px-2.5 py-1 rounded-full text-latte border border-roseTea/20 text-xs font-medium cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap';
        } else {
          hoursEl.innerHTML = `${lucideIcon('clock', 'w-3.5 h-3.5 shrink-0 text-[var(--ink-l3)]')}<span class="rb-hours-text-fade">未提供時段</span>`;
          hoursEl.className = 'rb-btn rb-btn-secondary px-2.5 py-1 rounded-full text-[var(--ink-l3)] text-xs font-medium cursor-pointer text-left inline-flex items-center gap-1 min-w-0 max-w-full whitespace-nowrap';
        }
      }

      renderPreviewWeeklyDrawer(spot);
      renderStoreInfoMicroCard(spot);

      const comments = Array.isArray(spot.comments) ? spot.comments : [];
      const commentCountBadge = document.getElementById('commentCountBadge');
      const commentList = document.getElementById('commentList');
      if (commentCountBadge) commentCountBadge.textContent = `${comments.length} 則留言`;
      if (commentList) {
        const sameSpotAsLast = lastRenderedCommentMeta.spotId === spot.id;
        const prevCommentCount = sameSpotAsLast ? lastRenderedCommentMeta.count : 0;
        lastRenderedCommentMeta = { spotId: spot.id, count: comments.length };

        if (comments.length === 0) {
          commentList.innerHTML = `<div class="rb-comment-empty-trough py-6 px-4 text-center">還沒有留言，快寫下這站的必吃或提醒給另一半吧</div>`;
        } else {
          commentList.innerHTML = comments.map((c, cIdx) => {
            const isMine = c.author === state.nickname;
            const shouldEnterComment = !sameSpotAsLast || cIdx >= prevCommentCount;
            const enterCls = shouldEnterComment ? 'rb-card-enter' : '';
            const staggerVal = !sameSpotAsLast ? Math.min(cIdx, 5) : 0;
            return `
              <div style="--stagger-index:${staggerVal}" class="${enterCls} flex flex-col ${isMine ? 'items-end' : 'items-start'}">
                <div class="max-w-[85%] rounded-2xl px-3.5 py-2 shadow-2xs ${
                  isMine
                    ? 'bg-gradient-to-br from-roseTea to-roseDeep text-white rounded-br-sm'
                    : 'bg-milk text-cocoa rounded-bl-sm border border-roseTea/15'
                }">
                  <div class="flex items-center gap-1.5 text-[10px] ${isMine ? 'text-white/85' : 'text-latte'} mb-0.5">
                    <span class="font-bold">${escapeHtml(c.author || '旅伴')}</span>
                    <span>${escapeHtml(c.time || '')}</span>
                  </div>
                  <p class="leading-relaxed break-words">${escapeHtml(c.text || '')}</p>
                </div>
              </div>
            `;
          }).join('');
          commentList.scrollTop = commentList.scrollHeight;
        }
      }
      };

      if (shouldAnimateSwap) {
        playDetailDepthRise(opts.slideDirection || 1, commitPreviewDom);
      } else {
        if (detailSwitchExitTimer) {
          clearTimeout(detailSwitchExitTimer);
          detailSwitchExitTimer = null;
          detailSwitchToken++;
        }
        commitPreviewDom();
        if (detailAnimBody) {
          if (typeof detailAnimBody.getAnimations === 'function') {
            detailAnimBody.getAnimations().forEach((a) => a.cancel());
          }
          detailAnimBody.style.transform = 'translate3d(0, 0, 0) scale(1)';
          detailAnimBody.style.opacity = '1';
        }
      }

      renderInteractiveMap();
    }

    // ==========================================
    // 9. Google Maps 120Hz 向量互動地圖（官方 Bootstrap Loader + importLibrary + AdvancedMarkerElement）
    // ==========================================
    const GOOGLE_MAPS_JS_API_KEY = 'AIzaSyBhMo4q3-measrt9lTdUECxrLPsb0ow4xQ';
    // Google Cloud Vector Map ID 設定位置：若尚未配置正式 Vector Map ID，預設降級為 'DEMO_MAP_ID' 以確保 AdvancedMarkerElement 正常運作
    const CONFIGURED_GOOGLE_MAPS_ID = '8f10938ac126c5a3522486cd';
    const MAP_ID = (CONFIGURED_GOOGLE_MAPS_ID && CONFIGURED_GOOGLE_MAPS_ID.trim()) || 'DEMO_MAP_ID';

    let activeMapEngine = 'pending'; // 'pending' | 'google' | 'leaflet'
    let gmapApiLoadState = 'idle';   // 'idle' | 'loading' | 'ready' | 'failed'
    let gmapApiLoadTimer = null;
    let gmapMapCtor = null;
    let gmapInfoWindowCtor = null;
    let gmapPolylineCtor = null;
    let gmapRenderingType = null;
    let gmapAdvancedMarkerCtor = null;
    let gmapInstance = null;
    let gmapMarkers = [];
    let gmapRouteLine = null;
    let gmapInfoWindow = null;

    let mapInstance = null;
    let mapMarkerLayer = null;
    let mapRouteLine = null;
    let lastFocusedSpotId = null;

    // Web Mercator 像素位移換算經緯度（手機端精準將焦點上移至上方 65% 無遮擋地圖視野）
    function offsetLatLngByPixels(lat, lng, dxPx, dyPx, zoom) {
      const scale = 256 * Math.pow(2, zoom);
      const siny = Math.min(Math.max(Math.sin((lat * Math.PI) / 180), -0.9999), 0.9999);
      const worldX = (0.5 + lng / 360) * scale;
      const worldY = (0.5 - Math.log((1 + siny) / (1 - siny)) / (4 * Math.PI)) * scale;
      const nextLng = ((worldX + dxPx) / scale - 0.5) * 360;
      const nextY = (worldY + dyPx) / scale;
      const nextLat = (2 * Math.atan(Math.exp((0.5 - nextY) * 2 * Math.PI)) - Math.PI / 2) * (180 / Math.PI);
      return [nextLat, nextLng];
    }

    function buildSpotMapPopupHtml(spot, idx) {
      const dayHours = getSpotHoursForPlannedDate(spot);
      const formattedHours = formatSpotHoursDisplay(dayHours);
      const compactPrice = formatPriceDisplay(spot, 'compact');
      const cleanCat = stripUiEmoji(spot.category || '') || '約會地點';
      const hoursLine = dayHours
        ? `<div style="margin-top:4px;font-size:11px;color:${formattedHours.isClosed ? '#dc2626' : '#5C5651'};font-weight:${formattedHours.isClosed ? '700' : '500'};">營業：${escapeHtml(formattedHours.text)}</div>`
        : '';
      const phoneLine = spot.phone
        ? `<div style="margin-top:3px;font-size:11px;color:#1C1917;font-weight:600;">電話：${escapeHtml(spot.phone)}</div>`
        : '';
      const addrLine = spot.address
        ? `<div style="margin-top:3px;font-size:11px;color:#5C5651;">${escapeHtml(spot.address)}</div>`
        : '';
      return `
        <div style="min-width:160px;max-width:240px;line-height:1.45;font-family:'PingFang TC','Noto Sans TC',-apple-system,sans-serif;">
          <div style="font-weight:700;font-size:13px;color:#1C1917;">#${idx + 1} ${escapeHtml(spot.name)}</div>
          <div style="font-size:11px;color:#5C5651;margin-top:2px;display:flex;align-items:center;gap:4px;"><span>${escapeHtml(cleanCat)}</span>${spot.rating ? `<span>·</span><span style="color:#C57E1E;font-weight:600;display:inline-flex;align-items:center;gap:2px;">${renderIcon('star-filled', 'w-3 h-3')}<span>${escapeHtml(spot.rating)}</span></span>` : ''}${compactPrice ? `<span>· ${escapeHtml(compactPrice)}</span>` : ''}</div>
          ${hoursLine}
          ${phoneLine}
          ${addrLine}
        </div>
      `;
    }

    function activateLeafletFallback(silent) {
      if (gmapApiLoadTimer) {
        clearTimeout(gmapApiLoadTimer);
        gmapApiLoadTimer = null;
      }
      if (gmapInstance) {
        clearGoogleMapOverlays();
        gmapInstance = null;
      }
      const container = document.getElementById('interactiveMap');
      if (container && activeMapEngine !== 'leaflet') {
        container.replaceChildren();
      }
      gmapApiLoadState = 'failed';
      activeMapEngine = 'leaflet';
      lastFocusedSpotId = null;
      if (!silent) {
        showToast('向量地圖暫時無法載入，已自動切換為高清備援地圖');
      }
      renderInteractiveMap();
    }

    window.gm_authFailure = function () {
      activateLeafletFallback(false);
    };

    // Google Maps 官方輕量動態載入器（Bootstrap Loader：非阻塞掛載 google.maps.importLibrary）
    function installGoogleMapsBootstrap(bootstrapParams) {
      if (window.google && window.google.maps && typeof window.google.maps.importLibrary === 'function') {
        return;
      }
      ((g) => {
        var h, a, k, p = 'The Google Maps JavaScript API', c = 'google', l = 'importLibrary', q = '__ib__', m = document, b = window;
        b = b[c] || (b[c] = {});
        var d = b.maps || (b.maps = {}), r = new Set(), e = new URLSearchParams();
        var u = () => h || (h = new Promise(async (f, n) => {
          await (a = m.createElement('script'));
          a.id = 'googleMapsJsApiScript';
          e.set('libraries', [...r] + '');
          for (k in g) e.set(k.replace(/[A-Z]/g, (t) => '_' + t[0].toLowerCase()), g[k]);
          e.set('callback', c + '.maps.' + q);
          a.src = `https://maps.${c}apis.com/maps/api/js?` + e;
          d[q] = f;
          a.onerror = () => (h = n(Error(p + ' could not load.')));
          a.nonce = m.querySelector('script[nonce]')?.nonce || '';
          m.head.append(a);
        }));
        d[l] ? console.warn(p + ' only loads once. Ignoring:', g) : (d[l] = (f, ...n) => r.add(f) && u().then(() => d[l](f, ...n)));
      })(bootstrapParams);
    }

    async function loadGoogleMapsApi() {
      if (!GOOGLE_MAPS_JS_API_KEY) {
        activateLeafletFallback(true);
        return;
      }
      if (gmapMapCtor && gmapAdvancedMarkerCtor) {
        gmapApiLoadState = 'ready';
        activeMapEngine = 'google';
        return;
      }
      if (gmapApiLoadState === 'loading' || gmapApiLoadState === 'failed') return;

      gmapApiLoadState = 'loading';
      gmapApiLoadTimer = setTimeout(() => {
        if (gmapApiLoadState === 'loading') {
          activateLeafletFallback(true);
        }
      }, 7500);

      try {
        installGoogleMapsBootstrap({
          key: GOOGLE_MAPS_JS_API_KEY,
          v: 'weekly',
          language: 'zh-TW',
          region: 'TW'
        });

        const [mapsLib, markerLib] = await Promise.all([
          window.google.maps.importLibrary('maps'),
          window.google.maps.importLibrary('marker')
        ]);

        if (gmapApiLoadTimer) {
          clearTimeout(gmapApiLoadTimer);
          gmapApiLoadTimer = null;
        }
        if (gmapApiLoadState === 'failed') return;

        gmapMapCtor = (mapsLib && mapsLib.Map) || (window.google.maps && window.google.maps.Map) || null;
        gmapInfoWindowCtor = (mapsLib && mapsLib.InfoWindow) || (window.google.maps && window.google.maps.InfoWindow) || null;
        gmapPolylineCtor = (mapsLib && mapsLib.Polyline) || (window.google.maps && window.google.maps.Polyline) || null;
        gmapRenderingType = (mapsLib && mapsLib.RenderingType) || (window.google.maps && window.google.maps.RenderingType) || null;
        gmapAdvancedMarkerCtor = (markerLib && markerLib.AdvancedMarkerElement)
          || (window.google.maps && window.google.maps.marker && window.google.maps.marker.AdvancedMarkerElement)
          || null;

        if (gmapMapCtor && gmapAdvancedMarkerCtor) {
          gmapApiLoadState = 'ready';
          activeMapEngine = 'google';
          lastFocusedSpotId = null;
          renderInteractiveMap();
        } else {
          activateLeafletFallback(true);
        }
      } catch (err) {
        activateLeafletFallback(true);
      }
    }

    function ensureGoogleMap() {
      const container = document.getElementById('interactiveMap');
      const MapCtor = gmapMapCtor || (window.google && window.google.maps && window.google.maps.Map);
      if (!container || typeof MapCtor !== 'function') {
        return null;
      }
      if (!gmapInstance) {
        if (mapInstance) {
          try { mapInstance.remove(); } catch (e) {}
          mapInstance = null;
          mapMarkerLayer = null;
          mapRouteLine = null;
        }
        container.replaceChildren();
        const mapOptions = {
          center: { lat: 25.0330, lng: 121.5654 },
          zoom: 12,
          mapId: MAP_ID,
          gestureHandling: 'greedy',
          clickableIcons: false,
          disableDefaultUI: true,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: false,
          rotateControl: false,
          zoomControl: false
        };
        const rt = gmapRenderingType || (window.google && window.google.maps && window.google.maps.RenderingType);
        if (rt && rt.VECTOR) {
          mapOptions.renderingType = rt.VECTOR;
        }
        gmapInstance = new MapCtor(container, mapOptions);
        const InfoWindowCtor = gmapInfoWindowCtor || (window.google && window.google.maps && window.google.maps.InfoWindow);
        if (typeof InfoWindowCtor === 'function') {
          gmapInfoWindow = new InfoWindowCtor({ maxWidth: 260 });
        }
        if (typeof gmapInstance.addListener === 'function') {
          gmapInstance.addListener('click', () => {
            closeAllCustomDropdowns();
          });
          gmapInstance.addListener('dragstart', () => {
            cancelActiveMapCamera();
          });
        }
        bindMapTouchInterrupt(container);
        activeMapEngine = 'google';
      }
      return gmapInstance;
    }

    function ensureLeafletMap() {
      const container = document.getElementById('interactiveMap');
      if (!container || typeof L === 'undefined') return null;
      if (!mapInstance) {
        mapInstance = L.map(container, {
          zoomControl: false,
          scrollWheelZoom: true,
          preferCanvas: true,
          zoomAnimation: true,
          fadeAnimation: true,
          markerZoomAnimation: true,
          zoomSnap: 0.25,
          zoomDelta: 0.75,
          wheelPxPerZoomLevel: 90
        }).setView([25.0330, 121.5654], 12);

        L.tileLayer('https://mt{s}.google.com/vt/lyrs=m&hl=zh-TW&gl=TW&scale=2&x={x}&y={y}&z={z}', {
          subdomains: ['0', '1', '2', '3'],
          maxZoom: 19,
          keepBuffer: 4,
          updateWhenIdle: true,
          attribution: '&copy; Google Maps'
        }).addTo(mapInstance);

        mapMarkerLayer = L.layerGroup().addTo(mapInstance);
        mapInstance.on('click', () => {
          closeAllCustomDropdowns();
        });
        mapInstance.on('dragstart', () => {
          cancelActiveMapCamera();
        });
        bindMapTouchInterrupt(container);
      } else {
        setTimeout(() => {
          if (mapInstance) mapInstance.invalidateSize();
        }, 60);
      }
      return mapInstance;
    }

    function canUseGoogleMapsEngine() {
      const MapCtor = gmapMapCtor || (window.google && window.google.maps && window.google.maps.Map);
      const AdvCtor = gmapAdvancedMarkerCtor || (window.google && window.google.maps && window.google.maps.marker && window.google.maps.marker.AdvancedMarkerElement);
      return gmapApiLoadState !== 'failed'
        && activeMapEngine !== 'leaflet'
        && typeof MapCtor === 'function'
        && typeof AdvCtor === 'function';
    }

    function ensureInteractiveMap() {
      if (canUseGoogleMapsEngine()) {
        return ensureGoogleMap();
      }
      if (activeMapEngine === 'leaflet' || gmapApiLoadState === 'failed' || !GOOGLE_MAPS_JS_API_KEY) {
        return ensureLeafletMap();
      }
      loadGoogleMapsApi();
      return null;
    }

    function invalidateInteractiveMapSize() {
      if (activeMapEngine === 'google' && gmapInstance && window.google && window.google.maps && google.maps.event) {
        google.maps.event.trigger(gmapInstance, 'resize');
      } else if (mapInstance) {
        mapInstance.invalidateSize();
      }
    }

    let pendingGmapZoomTarget = null;
    let pendingGmapZoomResetTimer = null;

    // 自訂暖粉地圖縮放控制器（同步支援 Google Maps WebGL 向量縮放與 Leaflet 備援，支援連點累加）
    function zoomInteractiveMap(delta) {
      const step = Number(delta) || 0;
      if (!step) return;
      if (canUseGoogleMapsEngine() && gmapInstance) {
        const curZoom = typeof gmapInstance.getZoom === 'function' ? Number(gmapInstance.getZoom()) : 13;
        const baseZoom = pendingGmapZoomTarget !== null
          ? pendingGmapZoomTarget
          : (Number.isFinite(curZoom) ? Math.round(curZoom) : 13);
        const targetZoom = Math.max(3, Math.min(20, baseZoom + step));
        pendingGmapZoomTarget = targetZoom;
        if (pendingGmapZoomResetTimer) clearTimeout(pendingGmapZoomResetTimer);
        pendingGmapZoomResetTimer = setTimeout(() => { pendingGmapZoomTarget = null; }, 260);

        const curCenter = typeof gmapInstance.getCenter === 'function' ? gmapInstance.getCenter() : null;
        if (curCenter && typeof curCenter.lat === 'function' && typeof curCenter.lng === 'function' && typeof gmapInstance.moveCamera === 'function') {
          animateGoogleMapCamera(gmapInstance, curCenter.lat(), curCenter.lng(), targetZoom, 180);
        } else if (typeof gmapInstance.setZoom === 'function') {
          gmapInstance.setZoom(targetZoom);
        }
        return;
      }
      if (mapInstance && typeof mapInstance.getZoom === 'function' && typeof mapInstance.setZoom === 'function') {
        const curZoom = Number(mapInstance.getZoom());
        const targetZoom = Math.max(3, Math.min(19, (Number.isFinite(curZoom) ? curZoom : 13) + step));
        mapInstance.setZoom(targetZoom, { animate: true });
      }
    }

    function clearGoogleMapOverlays() {
      gmapMarkers.forEach((m) => {
        try {
          if ('map' in m && typeof m.setMap !== 'function') {
            m.map = null;
          } else if (typeof m.setMap === 'function') {
            m.setMap(null);
          }
        } catch (e) {}
      });
      gmapMarkers = [];
      if (gmapRouteLine) {
        try { gmapRouteLine.setMap(null); } catch (e) {}
        gmapRouteLine = null;
      }
    }

    function buildMapPinHtml(spot, incNum, isSelected) {
      const spotIdAttr = escapeHtml(spot && spot.id ? spot.id : '');
      const isIncluded = Boolean(spot && spot.checked && incNum > 0);
      if (isIncluded) {
        const cls = `pin-badge pin-checked${isSelected ? ' is-selected pin-selected' : ''}`;
        return `<div class="${cls}" data-pin-kind="included" data-pin-spot-id="${spotIdAttr}">${incNum}</div>`;
      }
      const voteCount = getSpotVoteInfo(spot).count;
      const hasVotes = voteCount > 0;
      const cls = `pin-badge pin-candidate pin-unchecked${hasVotes ? ' has-votes' : ''}${isSelected ? ' is-selected pin-selected' : ''}`;
      const fillAttr = hasVotes || isSelected ? 'currentColor' : 'none';
      const heartSvg = `<svg viewBox="0 0 24 24" fill="${fillAttr}" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>`;
      return `<div class="${cls}" data-pin-kind="candidate" data-pin-spot-id="${spotIdAttr}">${heartSvg}</div>`;
    }

    function renderGoogleInteractiveMap() {
      const map = ensureGoogleMap();
      if (!map) return;

      clearGoogleMapOverlays();

      const orderedSpots = getOrderedSpots();
      const incOrderMap = new Map();
      let incCounter = 0;
      orderedSpots.forEach((s) => {
        if (s && s.checked) incOrderMap.set(s.id, ++incCounter);
      });

      const checkedPath = [];
      let selectedLatLng = null;
      const AdvMarker = gmapAdvancedMarkerCtor || (window.google && window.google.maps && window.google.maps.marker && window.google.maps.marker.AdvancedMarkerElement);
      if (typeof AdvMarker !== 'function') return;

      orderedSpots.forEach((spot, idx) => {
        const pair = parseCoordPair(spot.coords);
        if (!pair) return;

        const pos = { lat: pair[0], lng: pair[1] };
        const isSelected = spot.id === state.selectedId;
        const incNum = incOrderMap.get(spot.id) || 0;
        if (spot.checked) checkedPath.push(pos);
        if (isSelected) selectedLatLng = pair;

        const zIdx = isSelected ? 3000 : (spot.checked ? 500 + incNum : 100);
        const titleLabel = incNum > 0 ? `#${incNum} ${spot.name}` : `候選 ${spot.name}`;
        const popupHtml = buildSpotMapPopupHtml(spot, incNum > 0 ? incNum - 1 : idx);

        const pinWrap = document.createElement('div');
        pinWrap.className = `gmap-pin-anchor${isSelected ? ' is-selected' : ''}`;
        pinWrap.setAttribute('data-marker-spot-id', spot.id);
        pinWrap.innerHTML = buildMapPinHtml(spot, incNum, isSelected);
        const marker = new AdvMarker({
          map,
          position: pos,
          content: pinWrap,
          title: titleLabel,
          zIndex: zIdx,
          gmpClickable: true
        });
        marker.__spotId = spot.id;

        if (marker && typeof marker.addListener === 'function') {
          marker.addListener('gmp-click', () => {
            closeAllCustomDropdowns();
            // 選中瞬間立刻動態拉高該標點 zIndex 置頂
            gmapMarkers.forEach((m, mIdx) => {
              try { m.zIndex = m === marker ? 3000 : (500 + mIdx); } catch (_) {}
            });
            if (gmapInfoWindow && !isMobileSheetViewport()) {
              gmapInfoWindow.setContent(popupHtml);
              gmapInfoWindow.open({ anchor: marker, map });
            }
            handleMapPinClick(spot.id);
          });
        }

        if (marker) gmapMarkers.push(marker);
      });

      const PolylineCtor = gmapPolylineCtor || (window.google && window.google.maps && window.google.maps.Polyline);
      if (checkedPath.length >= 2 && typeof PolylineCtor === 'function') {
        gmapRouteLine = new PolylineCtor({
          path: checkedPath,
          geodesic: true,
          strokeOpacity: 0,
          icons: [{
            icon: {
              path: 'M 0,-1 0,1',
              strokeColor: '#E04858',
              strokeOpacity: 0.88,
              strokeWeight: 3.5,
              scale: 3.2
            },
            offset: '0',
            repeat: '13px'
          }],
          map
        });
      }

      if (selectedLatLng && lastFocusedSpotId !== state.selectedId) {
        if (!deferMapPanForModalClose) {
          lastFocusedSpotId = state.selectedId;
          const currentZoom = typeof map.getZoom === 'function' ? (map.getZoom() || 12) : 12;
          panMapToLatLngSmart(map, selectedLatLng, Math.max(currentZoom, 14));
        }
      }
    }

    function renderInteractiveMap() {
      if (canUseGoogleMapsEngine()) {
        activeMapEngine = 'google';
        renderGoogleInteractiveMap();
        return;
      }
      if (activeMapEngine === 'pending' && gmapApiLoadState !== 'failed' && GOOGLE_MAPS_JS_API_KEY) {
        loadGoogleMapsApi();
        return;
      }

      const map = ensureLeafletMap();
      if (!map || !mapMarkerLayer) return;

      mapMarkerLayer.clearLayers();
      if (mapRouteLine) {
        map.removeLayer(mapRouteLine);
        mapRouteLine = null;
      }

      const orderedSpots = getOrderedSpots();
      const incOrderMap = new Map();
      let incCounter = 0;
      orderedSpots.forEach((s) => {
        if (s && s.checked) incOrderMap.set(s.id, ++incCounter);
      });

      const checkedLatLngs = [];
      let selectedLatLng = null;

      orderedSpots.forEach((spot, idx) => {
        const pair = parseCoordPair(spot.coords);
        if (!pair) return;

        const isSelected = spot.id === state.selectedId;
        const incNum = incOrderMap.get(spot.id) || 0;
        if (spot.checked) checkedLatLngs.push(pair);
        if (isSelected) selectedLatLng = pair;

        const size = spot.checked ? 30 : 24;

        const icon = L.divIcon({
          className: 'custom-pin-wrapper',
          html: buildMapPinHtml(spot, incNum, isSelected),
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2]
        });

        const marker = L.marker(pair, {
          icon,
          zIndexOffset: isSelected ? 3000 : (spot.checked ? 500 + incNum : 100)
        });

        marker.bindPopup(buildSpotMapPopupHtml(spot, incNum > 0 ? incNum - 1 : idx));

        marker.on('click', () => {
          if (isMobileSheetViewport() && typeof marker.closePopup === 'function') {
            marker.closePopup();
          }
          closeAllCustomDropdowns();
          handleMapPinClick(spot.id);
        });

        marker.addTo(mapMarkerLayer);
      });

      if (checkedLatLngs.length >= 2) {
        mapRouteLine = L.polyline(checkedLatLngs, {
          color: '#D47B7E',
          weight: 3.5,
          opacity: 0.88,
          dashArray: '7, 7'
        }).addTo(map);
      }

      if (selectedLatLng && lastFocusedSpotId !== state.selectedId) {
        if (!deferMapPanForModalClose) {
          lastFocusedSpotId = state.selectedId;
          panMapToLatLngSmart(map, selectedLatLng, Math.max(map.getZoom(), 14));
        }
      }
    }

    let activeMapViewMode = 'focus';
    let gmapCameraAnimRaf = 0;

    function syncMapViewModeButtons(mode) {
      activeMapViewMode = mode === 'overview' ? 'overview' : 'focus';
      document.querySelectorAll('[data-map-view]').forEach((btn) => {
        const isMatch = btn.getAttribute('data-map-view') === activeMapViewMode;
        btn.classList.toggle('is-active', isMatch);
        btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      });
    }

    // 精準計算多點邊界之目標中心與安全縮放比（避免 fitBounds 誇張飛躍與二次跳動縮放）
    function computeBoundsCamera(coords, containerEl, pad, maxZoom) {
      let minLat = Infinity;
      let maxLat = -Infinity;
      let minLng = Infinity;
      let maxLng = -Infinity;
      coords.forEach(([lat, lng]) => {
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
        if (lng < minLng) minLng = lng;
        if (lng > maxLng) maxLng = lng;
      });

      const w = Math.max(180, (containerEl && containerEl.clientWidth ? containerEl.clientWidth : window.innerWidth) - pad.left - pad.right);
      const h = Math.max(160, (containerEl && containerEl.clientHeight ? containerEl.clientHeight : window.innerHeight) - pad.top - pad.bottom);

      const latRad = (lat) => {
        const sin = Math.sin((lat * Math.PI) / 180);
        const radX2 = Math.log((1 + sin) / (1 - sin)) / 2;
        return Math.max(Math.min(radX2, Math.PI), -Math.PI) / 2;
      };
      const latFraction = Math.abs(latRad(maxLat) - latRad(minLat)) / Math.PI;
      const lngDiff = maxLng - minLng;
      const lngFraction = (lngDiff < 0 ? lngDiff + 360 : lngDiff) / 360;

      const zoomLat = latFraction > 0 ? Math.log2(h / 256 / latFraction) : maxZoom;
      const zoomLng = lngFraction > 0 ? Math.log2(w / 256 / lngFraction) : maxZoom;
      const rawZoom = Math.min(zoomLat, zoomLng, maxZoom);
      const targetZoom = Math.max(6, Math.min(maxZoom, Number(rawZoom.toFixed(2))));

      const midLat = (minLat + maxLat) / 2;
      const midLng = (minLng + maxLng) / 2;
      const dyPx = (pad.bottom - pad.top) / 2;
      const dxPx = (pad.right - pad.left) / 2;
      const shifted = offsetLatLngByPixels(midLat, midLng, dxPx, dyPx, targetZoom);

      return { lat: shifted[0], lng: shifted[1], zoom: targetZoom };
    }

    let leafletCameraAnimRaf = 0;

    // 隨時觸控中斷：使用者碰觸地圖或開始拖曳時，瞬間終止進行中的運鏡 rAF，絕不搶奪手勢
    function cancelActiveMapCamera() {
      if (gmapCameraAnimRaf) {
        cancelAnimationFrame(gmapCameraAnimRaf);
        gmapCameraAnimRaf = 0;
      }
      if (leafletCameraAnimRaf) {
        cancelAnimationFrame(leafletCameraAnimRaf);
        leafletCameraAnimRaf = 0;
      }
      if (mapInstance && typeof mapInstance.stop === 'function') {
        try { mapInstance.stop(); } catch (_) {}
      }
    }

    function bindMapTouchInterrupt(container) {
      if (!container || container.dataset.camInterruptBound === '1') return;
      container.dataset.camInterruptBound = '1';
      container.addEventListener('pointerdown', cancelActiveMapCamera, { passive: true, capture: true });
      container.addEventListener('touchstart', cancelActiveMapCamera, { passive: true, capture: true });
      container.addEventListener('wheel', cancelActiveMapCamera, { passive: true, capture: true });
    }

    // 選中目標圖釘微彈呼應（scale 1.18 -> 1.32 -> 1.18）
    function bounceSelectedMapPin() {
      const pin = document.querySelector('#interactiveMap .pin-badge.is-selected');
      if (!pin || typeof pin.animate !== 'function') return;
      pin.getAnimations().forEach(a => a.cancel());
      pin.animate(
        [
          { transform: 'scale(1.18)' },
          { transform: 'scale(1.32)', offset: 0.42 },
          { transform: 'scale(1.18)' }
        ],
        { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
    }

    function isGoogleVectorMap(map) {
      if (!map || typeof map.getRenderingType !== 'function') return false;
      const vectorType = window.google && window.google.maps && window.google.maps.RenderingType
        ? window.google.maps.RenderingType.VECTOR
        : 'VECTOR';
      return map.getRenderingType() === vectorType;
    }

    // Apple Maps 風格長尾 Quint 緩動運鏡（600ms，ease-out quint: 1 - (1 - t)^5）
    // Raster / Vector 雙相容：Vector 連續插值 center + zoom；Raster 僅高頻平滑插值 center，避免整數 zoom 跳磚閃爍
    function animateGoogleMapCamera(map, targetLat, targetLng, targetZoom, durationMs) {
      if (!map) return;
      cancelActiveMapCamera();

      const canMoveCamera = typeof map.moveCamera === 'function';
      const currentCenter = typeof map.getCenter === 'function' ? map.getCenter() : null;
      const startZoom = typeof map.getZoom === 'function' ? (map.getZoom() || targetZoom) : targetZoom;
      const startLat = currentCenter && typeof currentCenter.lat === 'function' ? currentCenter.lat() : targetLat;
      const startLng = currentCenter && typeof currentCenter.lng === 'function' ? currentCenter.lng() : targetLng;
      const dur = typeof durationMs === 'number' ? durationMs : 600;
      const vectorReady = isGoogleVectorMap(map);

      const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced || dur <= 0 || (Math.abs(startLat - targetLat) < 1e-6 && Math.abs(startLng - targetLng) < 1e-6 && Math.abs(startZoom - targetZoom) < 0.02)) {
        if (canMoveCamera && vectorReady) {
          map.moveCamera({ center: { lat: targetLat, lng: targetLng }, zoom: targetZoom, tilt: 0, heading: 0 });
        } else {
          if (typeof map.setZoom === 'function') map.setZoom(Math.round(targetZoom));
          if (typeof map.setCenter === 'function') map.setCenter({ lat: targetLat, lng: targetLng });
          else if (typeof map.panTo === 'function') map.panTo({ lat: targetLat, lng: targetLng });
        }
        return;
      }

      const startTime = performance.now();
      const roundedTargetZoom = Math.round(targetZoom);
      const step = (now) => {
        const rawT = Math.min(1, Math.max(0, (now - startTime) / dur));
        const eased = 1 - Math.pow(1 - rawT, 5);
        const curLat = startLat + (targetLat - startLat) * eased;
        const curLng = startLng + (targetLng - startLng) * eased;

        if (canMoveCamera && vectorReady) {
          map.moveCamera({
            center: { lat: curLat, lng: curLng },
            zoom: startZoom + (targetZoom - startZoom) * eased,
            tilt: 0,
            heading: 0
          });
        } else if (typeof map.setCenter === 'function') {
          map.setCenter({ lat: curLat, lng: curLng });
        } else if (canMoveCamera) {
          map.moveCamera({ center: { lat: curLat, lng: curLng }, zoom: startZoom, tilt: 0, heading: 0 });
        }

        if (rawT < 1) {
          gmapCameraAnimRaf = requestAnimationFrame(step);
        } else {
          gmapCameraAnimRaf = 0;
          if (!vectorReady && typeof map.setZoom === 'function' && Math.round(startZoom) !== roundedTargetZoom) {
            map.setZoom(roundedTargetZoom);
            if (typeof map.setCenter === 'function') map.setCenter({ lat: targetLat, lng: targetLng });
          }
        }
      };
      gmapCameraAnimRaf = requestAnimationFrame(step);
    }

    // Leaflet 備援同步採用 600ms 長尾 Quint 運鏡
    function animateLeafletMapCamera(map, targetLat, targetLng, targetZoom, durationMs) {
      if (!map) return;
      cancelActiveMapCamera();
      const center = typeof map.getCenter === 'function' ? map.getCenter() : null;
      const startLat = center ? center.lat : targetLat;
      const startLng = center ? center.lng : targetLng;
      const startZoom = typeof map.getZoom === 'function' ? (map.getZoom() || targetZoom) : targetZoom;
      const dur = typeof durationMs === 'number' ? durationMs : 600;
      const prefersReduced = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced || dur <= 0) {
        map.setView([targetLat, targetLng], targetZoom, { animate: false });
        return;
      }
      const startTime = performance.now();
      const step = (now) => {
        const rawT = Math.min(1, Math.max(0, (now - startTime) / dur));
        const eased = 1 - Math.pow(1 - rawT, 5);
        const curLat = startLat + (targetLat - startLat) * eased;
        const curLng = startLng + (targetLng - startLng) * eased;
        const curZoom = startZoom + (targetZoom - startZoom) * eased;
        map.setView([curLat, curLng], curZoom, { animate: false });
        if (rawT < 1) {
          leafletCameraAnimRaf = requestAnimationFrame(step);
        } else {
          leafletCameraAnimRaf = 0;
        }
      };
      leafletCameraAnimRaf = requestAnimationFrame(step);
    }

    // 計算手機端上方無遮擋地圖可視區域的上下內距（依三段式抽屜高度動態補償視覺中心）
    function getMobileMapVisualInsets(detentOverride) {
      const m = getMobileSheetDetentMetrics();
      const curDetent = getMobileSheetDetent();
      const target = detentOverride || (curDetent === 'full' ? 'half' : curDetent);
      const header = document.getElementById('appHeader');
      let topPad = 96;
      if (header && typeof header.getBoundingClientRect === 'function') {
        const rect = header.getBoundingClientRect();
        if (rect && rect.bottom > 20 && rect.bottom < m.vh * 0.4) {
          topPad = Math.round(rect.bottom + 10);
        }
      }
      const bottomPad = target === 'peek' ? m.peekVisible : m.halfVisible;
      return { top: topPad, bottom: bottomPad };
    }

    function panMapToLatLngSmart(map, pair, zoom, detentOverride) {
      if (!map || !pair) return;
      syncMapViewModeButtons('focus');
      const isGoogle = activeMapEngine === 'google' && map === gmapInstance;
      const currentZoom = typeof map.getZoom === 'function' ? (map.getZoom() || 12) : 12;
      const targetZoom = typeof zoom === 'number' ? zoom : Math.max(currentZoom, 14);
      let targetPair = pair;
      if (isMobileSheetViewport()) {
        const insets = getMobileMapVisualInsets(detentOverride);
        const dyPx = Math.round((insets.bottom - insets.top) / 2);
        targetPair = offsetLatLngByPixels(pair[0], pair[1], 0, dyPx, targetZoom);
      }

      bounceSelectedMapPin();
      if (isGoogle) {
        animateGoogleMapCamera(map, targetPair[0], targetPair[1], targetZoom, 600);
        return;
      }
      animateLeafletMapCamera(map, targetPair[0], targetPair[1], targetZoom, 600);
    }

    function hasNearbyMapSpot(targetSpot, thresholdMeters = 220) {
      const targetPair = targetSpot ? parseCoordPair(targetSpot.coords) : null;
      if (!targetPair) return false;
      const toRad = (deg) => (deg * Math.PI) / 180;
      const [lat1, lng1] = targetPair;
      return (state.spots || []).some((other) => {
        if (!other || other.id === targetSpot.id) return false;
        const p2 = parseCoordPair(other.coords);
        if (!p2) return false;
        const dLat = toRad(p2[0] - lat1);
        const dLng = toRad(p2[1] - lng1);
        const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(p2[0])) * Math.sin(dLng / 2) ** 2;
        const distM = 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return distM < thresholdMeters;
      });
    }

    function focusSpotPairOnActiveMap(spot, detentOverride) {
      if (!spot) return;
      const pair = parseCoordPair(spot.coords);
      if (!pair) return;
      const map = activeMapEngine === 'google' ? gmapInstance : mapInstance;
      if (!map) return;
      lastFocusedSpotId = spot.id;
      const currentZoom = typeof map.getZoom === 'function' ? (map.getZoom() || 12) : 12;
      const minZoom = hasNearbyMapSpot(spot, 220) ? 16.5 : 14.5;
      panMapToLatLngSmart(map, pair, Math.max(currentZoom, minZoom), detentOverride);
    }

    function fitAllMapMarkers(detentOverride) {
      const map = ensureInteractiveMap();
      if (!map) return;
      syncMapViewModeButtons('overview');
      const coords = state.spots.map(s => parseCoordPair(s.coords)).filter(Boolean);
      const mobileInsets = isMobileSheetViewport() ? getMobileMapVisualInsets(detentOverride) : null;
      // 調高近距離行程最大縮放上限（17.5），確保相距 < 200m 的 #1 與 #2 清楚拉開、輕鬆點選
      const fitMaxZoom = 17.5;

      if (activeMapEngine === 'google' && map === gmapInstance) {
        if (coords.length === 0) {
          animateGoogleMapCamera(map, 23.6978, 120.9605, 7, 600);
          showToast('尚無已定位的站點座標');
          return;
        }
        if (coords.length === 1) {
          panMapToLatLngSmart(map, coords[0], 15.5, detentOverride);
          return;
        }
        const pad = mobileInsets
          ? { top: mobileInsets.top + 14, right: 24, bottom: mobileInsets.bottom + 20, left: 24 }
          : { top: 45, right: 45, bottom: 45, left: 45 };
        const cam = computeBoundsCamera(coords, document.getElementById('interactiveMap'), pad, fitMaxZoom);
        animateGoogleMapCamera(map, cam.lat, cam.lng, cam.zoom, 600);
        return;
      }

      if (coords.length === 0) {
        animateLeafletMapCamera(map, 23.6978, 120.9605, 7, 600);
        showToast('尚無已定位的站點座標');
        return;
      }
      if (coords.length === 1) {
        panMapToLatLngSmart(map, coords[0], 15.5, detentOverride);
        return;
      }
      const pad = mobileInsets
        ? { top: mobileInsets.top + 14, right: 24, bottom: mobileInsets.bottom + 20, left: 24 }
        : { top: 45, right: 45, bottom: 45, left: 45 };
      const cam = computeBoundsCamera(coords, document.getElementById('interactiveMap'), pad, fitMaxZoom);
      animateLeafletMapCamera(map, cam.lat, cam.lng, cam.zoom, 600);
    }

    // 按需單次 GPS 定位（停用耗電 watchPosition，採 getCurrentPosition + 15s 快取；等待時於 ⌖ 顯示呼吸脈衝，失敗則無縫聚焦目前站點）
    let userLocationMarker = null;
    function locateUserOnceOnMap(btnEl) {
      const btn = btnEl || document.getElementById('mobileLocateUserBtn');
      const map = ensureInteractiveMap();
      if (!navigator.geolocation || typeof navigator.geolocation.getCurrentPosition !== 'function') {
        focusSelectedMapMarker();
        return;
      }
      if (btn) btn.classList.add('is-locating');
      showStatusPill('正在鎖定位置…', 1800, 'neutral');
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (btn) btn.classList.remove('is-locating');
          const lat = pos && pos.coords ? pos.coords.latitude : null;
          const lng = pos && pos.coords ? pos.coords.longitude : null;
          if (typeof lat !== 'number' || typeof lng !== 'number') {
            focusSelectedMapMarker();
            return;
          }
          if (map) {
            if (activeMapEngine === 'google' && map === gmapInstance && typeof gmapAdvancedMarkerCtor === 'function') {
              try {
                if (userLocationMarker) userLocationMarker.map = null;
                const dot = document.createElement('div');
                dot.style.cssText = 'width:16px;height:16px;border-radius:999px;background:#2563EB;border:3px solid #FFFFFF;box-shadow:0 0 0 5px rgba(37,99,235,0.24),0 2px 8px rgba(15,23,42,0.25);';
                userLocationMarker = new gmapAdvancedMarkerCtor({ map, position: { lat, lng }, content: dot, title: '我的位置', zIndex: 2800 });
              } catch (_) {}
            }
            panMapToLatLngSmart(map, [lat, lng], 15.5);
          }
          showStatusPill('已定位目前位置', 1800, 'ok');
        },
        () => {
          if (btn) btn.classList.remove('is-locating');
          focusSelectedMapMarker();
        },
        { enableHighAccuracy: true, timeout: 6500, maximumAge: 15000 }
      );
    }

    function focusSelectedMapMarker(detentOverride) {
      const map = ensureInteractiveMap();
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!map || !spot) return;
      const pair = parseCoordPair(spot.coords);
      if (!pair) {
        showToast('此站點正在定位中，請稍候...');
        return;
      }
      lastFocusedSpotId = spot.id;
      const targetZoom = hasNearbyMapSpot(spot, 220) ? 16.8 : 15;
      panMapToLatLngSmart(map, pair, targetZoom, detentOverride);
    }

    // ==========================================
    // 10. 站點操作、留言、路線時間軸與精準匯出
    // ==========================================
    function formatSpotForDirectionsParam(spot) {
      if (!spot) return '';
      const name = String(spot.name || '').trim();
      const addr = String(spot.address || '').trim();
      if (name && addr) {
        // 附帶地址鎖定正確分店，避免同名店家被 Google 地圖導去其他縣市
        const normName = normalizeCityToken(name);
        const district = extractTaiwanDistrict(addr);
        if (district && !normName.includes(district)) {
          return `${name} ${addr}`;
        }
      }
      if (name) return name;
      if (spot.coords) return spot.coords;
      return '';
    }

    function scrollMobileListToSpot(spotId, highlight) {
      const listEl = document.getElementById('spotList');
      const scrollBody = document.getElementById('mobileSheetScrollBody');
      if (!listEl || !spotId) return;
      const row = listEl.querySelector(`[data-spot-id="${spotId}"]`);
      if (!row) return;
      if (scrollBody && isMobileSheetViewport()) {
        const bodyRect = scrollBody.getBoundingClientRect();
        const rowRect = row.getBoundingClientRect();
        const relativeTop = scrollBody.scrollTop + (rowRect.top - bodyRect.top);
        const targetTop = Math.max(0, relativeTop - 14);
        if (typeof scrollBody.scrollTo === 'function') {
          scrollBody.scrollTo({ top: targetTop, behavior: 'smooth' });
        } else {
          scrollBody.scrollTop = targetTop;
        }
      } else if (typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      if (highlight) {
        const card = row.querySelector('.rb-spot-card');
        if (card) {
          card.classList.remove('rb-reorder-highlight');
          void card.offsetWidth;
          card.classList.add('rb-reorder-highlight');
          setTimeout(() => card.classList.remove('rb-reorder-highlight'), 780);
        }
      }
    }

    // 情境聚焦：行動端點擊地圖圖釘一律半展開並滑入「地點詳情」，消除模式誤差並自然引導使用者發現右側詳情頁
    function handleMapPinClick(spotId) {
      if (!state.spots.some(s => s.id === spotId)) return;
      const changed = state.selectedId !== spotId;
      if (changed) previewWeeklyDrawerOpen = false;
      state.selectedId = spotId;

      const isMobile = isMobileSheetViewport();

      renderSpotList();
      renderPreview({
        smoothRail: true,
        animateContent: changed
      });

      if (isMobile) {
        const alreadyOnDetail = getMobileExpandedPane() === 'detail';
        if (getMobileSheetDetent() !== 'half') {
          snapToDetent('half', 0, {
            pane: 'detail',
            recenterMap: false,
            resetDetailScroll: !alreadyOnDetail,
            guideToInfoCard: true,
            fromUserGesture: true
          });
        } else {
          setMobileExpandedPane('detail', false, {
            resetDetailScroll: !alreadyOnDetail,
            guideToInfoCard: true,
            fromUserGesture: true
          });
        }
        if (detailCarousel) detailCarousel.sync(getOrderedSpots(), spotId, true);
        const spot = state.spots.find(s => s.id === spotId);
        if (spot) focusSpotPairOnActiveMap(spot, 'half');
      } else if (changed) {
        scrollMobileListToSpot(spotId, true);
      }
    }

    // 設計即引導：行動端點擊清單卡片 → 半展開露出地圖對焦 ＋ 橫向滑進詳情頁，讓使用者一次建立左右雙頁空間心智
    function handleSpotCardTap(id) {
      if (!state.spots.some(s => s.id === id)) return;
      if (isMobileSheetViewport()) {
        openSpotDetailFromList(id);
        return;
      }
      playCardTapFeedback(id);
      selectSpot(id, true);
    }

    function selectSpot(id, autoSwitchOnMobile) {
      if (!state.spots.some(s => s.id === id)) return;
      if (state.selectedId !== id) previewWeeklyDrawerOpen = false;
      state.selectedId = id;
      renderSpotList();
      renderPreview();
      if (isMobileSheetViewport()) {
        if (autoSwitchOnMobile) {
          if (getMobileSheetDetent() === 'peek') {
            setMobileSheetDetent('half', { pane: 'detail', immediate: false, recenterMap: false });
          } else {
            setMobileExpandedPane('detail', false);
          }
        }
      } else if (autoSwitchOnMobile && window.innerWidth < 1024) {
        setMobileTab('map');
      }
    }

    function selectPreviewSpotById(id) {
      selectSpot(id, false);
    }


    // 相容包裝：所有既有關聯呼叫統一委派至單一 WAAPI 微互動工具 playMicroMotion()
    function playToggleMotion(btnEl, iconEl, isOn, colorVar, checkPathEl = null) {
      playMicroMotion('toggle', btnEl, { iconEl, isOn, colorVar, checkPathEl });
    }

    // 注意：CSS :active 以 transform: none !important 壓制，!important 會連 WAAPI 的 transform 一併蓋掉，故輕壓改動畫獨立 scale 屬性（不受影響）。
    // 開關按鈕統一單段觸控接管：pointerdown 以 WAAPI 80ms 輕壓至 0.965 並保持；
    // click 進入 playMicroMotion('toggle') 會先 cancel 此下壓並自 0.965 無縫單段釋放；
    // pointercancel／手指移出未點擊則平滑歸回 scale(1)
    function initToggleTactilePress() {
      if (document.body && document.body.dataset.togglePressBound === '1') return;
      if (document.body) document.body.dataset.togglePressBound = '1';
      let pressedBtn = null;
      let pressAnim = null;
      let releaseTimer = null;

      const releasePress = () => {
        if (releaseTimer) { clearTimeout(releaseTimer); releaseTimer = null; }
        const btn = pressedBtn;
        const anim = pressAnim;
        pressedBtn = null;
        pressAnim = null;
        if (!btn || !anim) return;
        // 已被 playMicroMotion 接手（animation 已 cancel）則不重複釋放
        if (anim.playState === 'idle') return;
        try { anim.cancel(); } catch (_) {}
        if (typeof btn.animate === 'function') {
          btn.animate(
            [{ scale: '0.965' }, { scale: '1' }],
            { duration: 140, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
          );
        }
      };

      document.addEventListener('pointerdown', (e) => {
        if (prefersReducedMotion()) return;
        const btn = e.target && typeof e.target.closest === 'function' ? e.target.closest('.rb-toggle-btn') : null;
        if (!btn || btn.disabled || typeof btn.animate !== 'function') return;
        releasePress();
        btn.getAnimations().forEach((a) => a.cancel());
        pressedBtn = btn;
        pressAnim = btn.animate(
          [{ scale: '1' }, { scale: '0.965' }],
          { duration: 80, easing: 'ease-out', fill: 'forwards' }
        );
      }, { passive: true });

      // 抬指後若沒有後續 click 接手（例如拖出按鈕），220ms 內自動歸位
      document.addEventListener('pointerup', () => {
        if (!pressedBtn) return;
        if (releaseTimer) clearTimeout(releaseTimer);
        releaseTimer = setTimeout(releasePress, 220);
      }, { passive: true });
      document.addEventListener('pointercancel', releasePress, { passive: true });
      document.addEventListener('pointerleave', (e) => {
        if (pressedBtn && e.target === pressedBtn) releasePress();
      }, { passive: true, capture: true });
    }

    function toggleSpotCheck(id) {
      const spot = state.spots.find(s => s.id === id);
      if (!spot) return;
      captureReorderFlip(id, 0);
      spot.checked = !spot.checked;
      const isIncluded = spot.checked;
      triggerHaptic('damped');
      renderAll();
      saveState();
      const escId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
      const cardCheckboxWrap = document.querySelector(`#spotList [data-spot-id="${escId}"] .rb-checkbox-wrap`);
      const cardCbInput = cardCheckboxWrap ? cardCheckboxWrap.querySelector('input.rb-spot-checkbox') : null;
      const cardTickPath = cardCheckboxWrap ? cardCheckboxWrap.querySelector('.rb-check-tick') : null;
      const detailCheckBtn = state.selectedId === id ? document.getElementById('menuCheckBtn') : null;
      const detailCheckSvg = detailCheckBtn ? document.getElementById('menuCheckSvg') : null;
      const detailTickPath = detailCheckBtn ? document.getElementById('menuCheckTick') : null;
      playToggleMotion(cardCheckboxWrap, cardCbInput, isIncluded, 'var(--status-ok)', cardTickPath);
      playToggleMotion(detailCheckBtn, detailCheckSvg, isIncluded, 'var(--status-ok)', detailTickPath);
    }

    function toggleMenuSpotCheck() {
      if (!state.selectedId) return;
      toggleSpotCheck(state.selectedId);
    }

    function animateVoteCountOdometer(valEl, delta) {
      if (!valEl || !delta || prefersReducedMotion() || typeof valEl.animate !== 'function') return;
      valEl.getAnimations().forEach(a => a.cancel());
      const startY = delta > 0 ? 11 : -11;
      valEl.animate(
        [
          { transform: `translate3d(0, ${startY}px, 0)`, opacity: 0.25 },
          { transform: 'translate3d(0, 0, 0)', opacity: 1 }
        ],
        { duration: 240, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
      );
    }

    function triggerVoteSpecularSweep(btnEl) {
      if (!btnEl || prefersReducedMotion()) return;
      btnEl.classList.remove('is-specular-sweeping');
      void btnEl.offsetWidth;
      btnEl.classList.add('is-specular-sweeping');
      if (btnEl.__specularSweepTimer) clearTimeout(btnEl.__specularSweepTimer);
      btnEl.__specularSweepTimer = setTimeout(() => {
        btnEl.classList.remove('is-specular-sweeping');
        btnEl.__specularSweepTimer = null;
      }, 460);
    }

    function toggleVote(id) {
      const spot = state.spots.find(s => s.id === id);
      if (!spot) return;

      const myRoleId = getActiveRoleId();
      const myName = getActiveRoleName();

      if (!spot.voters || typeof spot.voters !== 'object' || Array.isArray(spot.voters)) {
        spot.voters = {};
        if (typeof spot.votes === 'number' && spot.votes > 0) {
          for (let i = 0; i < spot.votes; i++) {
            spot.voters[`legacy_${i}`] = '早期旅伴';
          }
        }
      }

      captureReorderFlip(id, 0);

      // 檢查是否已投票（含舊字串鍵相容）並自動正規化至角色 ID（p1 / p2）
      const matchingLegacyKeys = Object.entries(spot.voters)
        .filter(([k, v]) => k !== 'p1' && k !== 'p2' && String(v || '').trim() === myName)
        .map(([k]) => k);
      const alreadyVoted = Boolean(spot.voters[myRoleId]) || matchingLegacyKeys.length > 0;
      matchingLegacyKeys.forEach((k) => { delete spot.voters[k]; });

      let added = false;
      if (alreadyVoted) {
        delete spot.voters[myRoleId];
        added = false;
      } else {
        spot.voters[myRoleId] = myName;
        added = true;
      }

      const updatedInfo = getSpotVoteInfo(spot);
      spot.votes = updatedInfo.count;
      if (added) {
        spot.lastVotedAt = Date.now();
      } else if (spot.votes === 0) {
        spot.lastVotedAt = 0;
      }
      delete spot.votedByMe;
      triggerHaptic('damped');
      renderAll();
      saveState();
      const escId = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id;
      const cardVoteBtn = document.querySelector(`#spotList [data-spot-id="${escId}"] [data-card-vote-btn]`);
      const cardHeartSvg = cardVoteBtn ? cardVoteBtn.querySelector('.rb-toggle-svg') : null;
      const detailVoteBtn = state.selectedId === id ? document.getElementById('menuVoteBtn') : null;
      const detailHeartSvg = detailVoteBtn ? document.getElementById('menuVoteSvg') : null;
      playToggleMotion(cardVoteBtn, cardHeartSvg, added, 'var(--accent-primary)', null);
      playToggleMotion(detailVoteBtn, detailHeartSvg, added, 'var(--accent-primary)', null);
      if (added) {
        triggerVoteSpecularSweep(detailVoteBtn);
        triggerVoteSpecularSweep(cardVoteBtn);
      }
      const detailVoteSlot = detailVoteBtn ? document.getElementById('menuVoteVotersInline') : null;
      if (detailVoteSlot) animateVoteCountOdometer(detailVoteSlot, added ? 1 : -1);
    }

    function toggleMenuSpotVote() {
      if (!state.selectedId) return;
      toggleVote(state.selectedId);
    }

    // 僅於已納入路線區內上移／下移相鄰站點（跨過任何候選地點不混排，並觸發 GPU FLIP）
    function moveIncludedSpot(spotId, delta) {
      if (!spotId || !delta) return;
      const includedIds = state.spots.filter(s => s && s.checked).map(s => s.id);
      const curPos = includedIds.indexOf(spotId);
      const targetPos = curPos + delta;
      if (curPos < 0 || targetPos < 0 || targetPos >= includedIds.length) return;
      const otherId = includedIds[targetPos];
      const idxA = state.spots.findIndex(s => s.id === spotId);
      const idxB = state.spots.findIndex(s => s.id === otherId);
      if (idxA < 0 || idxB < 0) return;
      captureReorderFlip(spotId, delta < 0 ? -1 : 1);
      const temp = state.spots[idxA];
      state.spots[idxA] = state.spots[idxB];
      state.spots[idxB] = temp;
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      renderAll();
      saveState();
    }

    function moveSpot(index, delta) {
      const newIndex = index + delta;
      if (index < 0 || newIndex < 0 || index >= state.spots.length || newIndex >= state.spots.length) return;
      const movedSpot = state.spots[index];
      captureReorderFlip(movedSpot ? movedSpot.id : null, delta < 0 ? -1 : 1);
      const [item] = state.spots.splice(index, 1);
      state.spots.splice(newIndex, 0, item);
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      renderAll();
      saveState();
    }

    let spotActionMenuTargetId = null;
    let spotActionMenuTriggerEl = null;
    let lastDeletedSpotSnapshot = null;
    let deletedSpotUndoTimer = null;

    function clearDeletedSpotUndo() {
      if (deletedSpotUndoTimer) {
        clearTimeout(deletedSpotUndoTimer);
        deletedSpotUndoTimer = null;
      }
      lastDeletedSpotSnapshot = null;
      dismissStatusMicroPillByTag('undo-delete');
    }

    function closeSpotActionMenu() {
      const backdrop = document.getElementById('spotActionMenuBackdrop');
      const popover = document.getElementById('spotActionMenuPopover');
      if (spotActionMenuTriggerEl) {
        spotActionMenuTriggerEl.setAttribute('aria-expanded', 'false');
      }
      spotActionMenuTriggerEl = null;
      spotActionMenuTargetId = null;
      if (popover) {
        popover.classList.remove('is-open');
        popover.setAttribute('aria-hidden', 'true');
      }
      if (backdrop) {
        backdrop.classList.remove('is-open');
        backdrop.setAttribute('aria-hidden', 'true');
      }
    }

    function openSpotActionMenu(e, spotId, sourceKind) {
      if (isMemoryReadOnly()) return;
      const resolvedId = spotId || state.selectedId;
      if (!resolvedId || !state.spots.some((s) => s && s.id === resolvedId)) return;
      const triggerEl = (e && e.currentTarget) || (e && e.target && typeof e.target.closest === 'function' ? e.target.closest('button') : null);
      const popover = document.getElementById('spotActionMenuPopover');
      const backdrop = document.getElementById('spotActionMenuBackdrop');
      if (!popover || !triggerEl) return;

      // 再次點擊同一顆「⋯」直接收合
      if (spotActionMenuTargetId === resolvedId && popover.classList.contains('is-open') && spotActionMenuTriggerEl === triggerEl) {
        closeSpotActionMenu();
        return;
      }

      closeAllCustomDropdowns();
      closeLgScrubPicker();
      closeSpotActionMenu();

      spotActionMenuTargetId = resolvedId;
      spotActionMenuTriggerEl = triggerEl;
      triggerEl.setAttribute('aria-expanded', 'true');
      triggerHaptic('tick');

      const rect = triggerEl.getBoundingClientRect();
      const vw = window.innerWidth || 390;
      const vh = window.innerHeight || 844;
      const menuW = 148;
      const menuH = 92;
      const gap = 6;
      const left = Math.max(12, Math.min(vw - menuW - 12, Math.round(rect.right - menuW)));
      const openAbove = (vh - rect.bottom) < (menuH + 24) && rect.top > (menuH + 24);
      const top = openAbove
        ? Math.max(12, Math.round(rect.top - menuH - gap))
        : Math.min(vh - menuH - 12, Math.round(rect.bottom + gap));

      popover.style.left = `${left}px`;
      popover.style.top = `${top}px`;
      popover.style.transformOrigin = openAbove ? 'right bottom' : 'right top';
      popover.setAttribute('data-menu-source', sourceKind || 'card');
      popover.setAttribute('aria-hidden', 'false');
      if (backdrop) {
        backdrop.classList.add('is-open');
        backdrop.setAttribute('aria-hidden', 'false');
      }
      popover.classList.add('is-open');
    }

    function handleSpotActionMenuEdit() {
      const targetId = spotActionMenuTargetId;
      closeSpotActionMenu();
      if (targetId) openSpotModal(targetId);
    }

    function handleSpotActionMenuDelete() {
      const targetId = spotActionMenuTargetId;
      closeSpotActionMenu();
      if (targetId) deleteSpot(targetId);
    }

    function deleteSpot(id) {
      const idx = state.spots.findIndex(s => s.id === id);
      if (idx < 0) return;
      const removed = state.spots[idx];
      const wasSelected = state.selectedId === id;
      const snapshotSpot = JSON.parse(JSON.stringify(removed));

      if (deletedSpotUndoTimer) clearTimeout(deletedSpotUndoTimer);
      lastDeletedSpotSnapshot = { spot: snapshotSpot, index: idx, wasSelected };
      deletedSpotUndoTimer = setTimeout(() => {
        deletedSpotUndoTimer = null;
        lastDeletedSpotSnapshot = null;
      }, 5400);

      captureReorderFlip(id, 0);
      state.spots.splice(idx, 1);
      if (wasSelected) {
        state.selectedId = state.spots[Math.min(idx, state.spots.length - 1)]?.id || null;
        lastFocusedSpotId = null;
        previewWeeklyDrawerOpen = false;
      }
      if (lastOrderBeforeOptimize) clearUndoOptimizeState();
      saveState();
      triggerHaptic('damped');
      renderAll();

      const shortRemoved = smartShortSpotName(removed.name) || removed.name;
      showStatusPill(`已刪除《${shortRemoved}》`, 5000, 'neutral', {
        tag: 'undo-delete',
        showProgress: true,
        actionLabel: '復原',
        onAction() {
          undoDeleteSpot();
        }
      });
    }

    function undoDeleteSpot() {
      const snap = lastDeletedSpotSnapshot;
      if (!snap || !snap.spot) return;
      clearDeletedSpotUndo();
      if (state.spots.some((s) => s && s.id === snap.spot.id)) return;

      captureReorderFlip(snap.spot.id, 0);
      const insertAt = Math.max(0, Math.min(state.spots.length, snap.index));
      state.spots.splice(insertAt, 0, snap.spot);
      if (snap.wasSelected || !state.selectedId) {
        state.selectedId = snap.spot.id;
        lastFocusedSpotId = null;
      }
      if (lastOrderBeforeOptimize) clearUndoOptimizeState();
      saveState();
      triggerHaptic('confirm');
      renderAll();

      const shortName = smartShortSpotName(snap.spot.name) || snap.spot.name;
      showStatusPill(`已復原《${shortName}》`, 1500, 'success');
    }

    function addComment(e) {
      e.preventDefault();
      const input = document.getElementById('commentInput');
      const text = input ? input.value.trim() : '';
      const spot = state.spots.find(s => s.id === state.selectedId);
      if (!text || !spot) return;

      if (!Array.isArray(spot.comments)) spot.comments = [];
      const now = new Date();
      const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      spot.comments.push({
        id: 'cmt-' + Date.now(),
        author: state.nickname,
        text,
        time: timeStr
      });
      input.value = '';
      saveState();
      renderSpotList();
      renderPreview();
    }

    function renderTimeline() {
      const el = document.getElementById('routeTimeline');
      if (!el) return;
      const checked = state.spots.filter(s => s.checked);
      if (checked.length === 0) {
        el.innerHTML = '<span class="text-latte">請勾選左側地點以建立串聯路線</span>';
        return;
      }
      el.innerHTML = checked.map((spot, idx) => {
        let arrow = '';
        if (idx < checked.length - 1) {
          const leg = estimateLegTravel(spot, checked[idx + 1], state.travelMode);
          arrow = leg
            ? `<span class="text-[10px] text-roseDeep font-bold shrink-0 px-1">→ ${escapeHtml(leg.timeText)} →</span>`
            : '<span class="text-roseTea font-bold shrink-0">→</span>';
        }
        return `
          <button type="button" data-timeline-id="${spot.id}" onclick="selectSpot('${spot.id}', true)"
            class="rb-btn rb-btn-secondary px-2.5 py-1 rounded-full text-cocoa font-medium shrink-0 cursor-pointer">
            ${idx + 1}. ${escapeHtml(spot.name)}
          </button>
          ${arrow}
        `;
      }).join('');

      if (pendingFlipReorder && pendingFlipReorder.timelineRects && pendingFlipReorder.timelineRects.size > 0) {
        playFlipReorder(el, '[data-timeline-id]', 'data-timeline-id', pendingFlipReorder.timelineRects, pendingFlipReorder.movedSpotId, null);
      }
    }

    function setTravelMode(mode) {
      if (!['transit', 'walking', 'driving'].includes(mode)) return;
      state.travelMode = mode;
      saveState();
      renderAll();
    }

    function updateModeButtons() {
      let activeBtn = null;
      document.querySelectorAll('.mode-btn').forEach(btn => {
        const isActive = btn.getAttribute('data-mode') === state.travelMode;
        if (isActive) activeBtn = btn;
        btn.className = isActive
          ? 'mode-btn is-active rb-btn h-8 px-3.5 rounded-full text-xs font-semibold text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1.5'
          : 'mode-btn rb-btn h-8 px-3.5 rounded-full text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1.5';
      });
      let activeMobileModeBtn = null;
      document.querySelectorAll('.mobile-mode-btn').forEach(btn => {
        const isActive = btn.getAttribute('data-mobile-mode') === state.travelMode;
        if (isActive) activeMobileModeBtn = btn;
        btn.className = isActive
          ? 'mobile-mode-btn is-active rb-btn h-8 rounded-full text-xs font-semibold text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1'
          : 'mobile-mode-btn rb-btn h-8 rounded-full text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer inline-flex items-center justify-center gap-1';
      });
      syncSegmentedIndicator('travelModeSegmented', 'travelModeIndicator', activeBtn);
      syncSegmentedIndicator('mobileTravelModeSegmented', 'mobileTravelModeIndicator', activeMobileModeBtn);
      syncNavProviderUI();
    }

    function openChainedRoute() {
      const checked = state.spots.filter(s => s.checked);
      if (checked.length === 0) {
        showToast('請先勾選至少 1 個約會地點再開始導航喔！');
        return;
      }
      if (!hasChosenNavProvider()) {
        openNavProviderPrompt(() => openChainedRoute());
        return;
      }
      const provider = getNavProvider();

      if (provider === 'apple') {
        const unified = supportsAppleUnifiedUrls();
        const url = buildAppleMapsRouteUrl(checked, state.travelMode, unified);
        if (!url) return;
        if (checked.length > 2 && !unified) {
          showToast('偵測到舊版系統，已開啟起終點導航；升級 iOS 18.4+ 可支援多停靠點', 4200);
        }
        window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }

      if (checked.length === 0) {
        showToast('請先勾選至少 1 個約會地點再開啟 Google 地圖導航喔！');
        return;
      }
      if (checked.length === 1) {
        const destination = encodeURIComponent(formatSpotForDirectionsParam(checked[0]));
        const url = `https://www.google.com/maps/dir/?api=1&destination=${destination}&travelmode=${encodeURIComponent(state.travelMode)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
        return;
      }
      const origin = encodeURIComponent(formatSpotForDirectionsParam(checked[0]));
      const destination = encodeURIComponent(formatSpotForDirectionsParam(checked[checked.length - 1]));
      const waypoints = checked.slice(1, -1).map(s => encodeURIComponent(formatSpotForDirectionsParam(s))).join('|');

      let url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=${encodeURIComponent(state.travelMode)}`;
      if (waypoints) url += `&waypoints=${waypoints}`;
      window.open(url, '_blank', 'noopener,noreferrer');
    }

    function copyItineraryText() {
      const checked = state.spots.filter(s => s.checked);
      if (checked.length === 0) {
        showToast('請先勾選至少 1 個約會地點再複製行程文字');
        return;
      }
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const modeMap = { transit: '🚇 大眾運輸', walking: '🚶 浪漫步行', driving: '🚗 開車 / 騎車' };
      const lines = [
        `💕 約會行程規劃（${dateInfo.dateStr} ${dateInfo.weekdayLabel}）`,
        `交通方式：${modeMap[state.travelMode] || '🚇 大眾運輸'}`,
        '━━━━━━━━━━━━━━'
      ];

      checked.forEach((spot, idx) => {
        const dayHours = getSpotHoursForPlannedDate(spot);
        const hoursStr = dayHours
          ? (dayHours.isClosed ? `⚠️ ${dateInfo.shortDay}公休` : `${dateInfo.shortDay} ${dayHours.text}`)
          : '未提供';
        const ratingStr = spot.rating ? ` ⭐${spot.rating}` : '';
        const priceStr = spot.priceLevel ? ` 💰${normalizePriceLevel(spot.priceLevel)}` : '';
        lines.push(`${idx + 1}. ${spot.name}【${spot.category || '約會站點'}】${ratingStr}${priceStr}`);
        if (spot.phone) lines.push(`   📞 電話：${spot.phone}`);
        if (spot.address) lines.push(`   📍 地址：${spot.address}`);
        lines.push(`   🕒 營業時間：${hoursStr}`);
        if (spot.note) lines.push(`   📝 筆記：${spot.note}`);
        if (spot.url) lines.push(`   🗺️ 地圖：${spot.url}`);
        if (idx < checked.length - 1) {
          const leg = estimateLegTravel(spot, checked[idx + 1], state.travelMode);
          if (leg) lines.push(`   ↓ ${leg.icon} 預估移動 ${leg.timeText}（約 ${leg.distText}）`);
        }
      });

      lines.push('━━━━━━━━━━━━━━');
      lines.push(`🔗 雙人共編連結：${window.location.href}`);

      if (copyTextToClipboard(lines.join('\n'))) {
        showStatusPill('已複製完整約會行程文字', 1800, 'success');
      } else {
        showStatusPill('無法自動複製，請手動複製行程', 2200, 'warning');
      }
    }

    function copyShareUrl() {
      if (copyTextToClipboard(window.location.href)) {
        showStatusPill('已複製雙人共編網址', 1800, 'success');
      } else {
        showStatusPill('無法自動複製網址，請從網址列複製', 2200, 'warning');
      }
    }

    function createNewRoom() {
      const newRoom = Math.random().toString(36).substring(2, 8).toUpperCase();
      if (db && state.roomId) {
        try { db.ref(`rooms/${state.roomId}`).off(); } catch (e) {}
      }
      resetBackgroundSyncTracker();
      state.roomId = newRoom;
      state.roomName = '';
      state.spots = [];
      state.selectedId = null;
      state.roles = {
        p1: { name: getRoleObj('p1').name, color: 'coral' },
        p2: { name: ROLE_META.p2.defaultName, color: 'mist-blue' }
      };
      state.activeRoleId = 'p1';
      saveRoleForRoom(newRoom, 'p1');
      rolePromptShownForRoom = newRoom;
      lastFocusedSpotId = null;
      lastOrderBeforeOptimize = null;
      previewWeeklyDrawerOpen = false;
      activeMobileTab = 'list';
      mobileTabScrollY.list = null;
      mobileTabScrollY.map = null;
      rememberRoomCode(newRoom);
      const rcEl = document.getElementById('roomCodeDisplay');
      if (rcEl) rcEl.textContent = newRoom;
      const syncRoomEl = document.getElementById('syncStatusRoomCode');
      if (syncRoomEl) syncRoomEl.textContent = newRoom;

      try {
        const params = new URLSearchParams(window.location.search);
        params.set('room', newRoom);
        window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
      } catch (e) {}

      saveState();
      renderAll();
      connectFirebaseBackground(newRoom);
      showStatusPill(`已建立新行程 #${newRoom}`, 1600, 'ok');
    }

    // 固定雙角色氣泡渲染：「點卡片＝選身分，點名稱膠囊 [ 鋐 ✎ ]＝直接原地改名」
    function renderRoleSwitcherPopover(isOnboarding) {
      const grid = document.getElementById('roleCardsGrid');
      const heading = document.getElementById('roleSwitcherHeading');
      const hint = document.getElementById('roleOnboardingHint');
      if (!grid) return;

      if (heading) {
        heading.textContent = isOnboarding ? '選擇你的角色開始共編' : '切換共編角色';
      }
      if (hint) {
        hint.textContent = isOnboarding
          ? '點選角色卡片切換身分，點擊名字即可直接改名'
          : '點卡片切換身分，點名字即可直接改名';
      }

      const activeId = getActiveRoleId();
      grid.innerHTML = ['p1', 'p2'].map((rid) => {
        const role = getRoleObj(rid);
        const meta = ROLE_META[rid];
        const isSelected = rid === activeId;
        const isEditing = editingRoleId === rid;

        if (isEditing) {
          return `
            <div class="rb-role-card is-selected" data-role-id="${rid}" onclick="event.stopPropagation()">
              <div class="flex items-center justify-between gap-1.5">
                <span class="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-[var(--ink-secondary)]">
                  <span class="rb-role-dot" data-role-color="${role.color}" aria-hidden="true"></span>
                  <span>${meta.slotLabel}</span>
                </span>
              </div>
              <form class="rb-role-inline-form" onsubmit="confirmInlineRoleRename(event, '${rid}')">
                <input id="roleInlineInput_${rid}" type="text" maxlength="16" required
                  value="${escapeHtml(role.name)}"
                  aria-label="修改${meta.slotLabel}名稱"
                  onkeydown="if(event.key==='Escape'){event.stopPropagation();cancelInlineRoleRename();}"
                  class="rb-role-inline-input" />
                <button type="submit" aria-label="儲存名稱" title="儲存名稱" class="rb-role-inline-save-btn">
                  <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
                </button>
              </form>
            </div>
          `;
        }

        return `
          <div role="button" tabindex="0"
            class="rb-role-card ${isSelected ? 'is-selected' : ''}"
            data-role-id="${rid}"
            aria-pressed="${isSelected ? 'true' : 'false'}"
            onclick="selectRole('${rid}')"
            onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectRole('${rid}');}">
            <div class="flex items-center justify-between gap-1.5 min-h-[20px]">
              <span class="inline-flex items-center gap-1.5 text-[10.5px] font-semibold ${isSelected ? 'text-[var(--ink-secondary)]' : 'text-[var(--ink-muted)]'}">
                <span class="rb-role-dot" data-role-color="${role.color}" aria-hidden="true"></span>
                <span>${meta.slotLabel}</span>
              </span>
              ${isSelected ? '<span class="text-[10px] font-bold text-[var(--accent-primary)]">目前</span>' : ''}
            </div>
            <button type="button" data-role-name-btn="${rid}" data-role-edit-btn="${rid}"
              onclick="event.stopPropagation(); startInlineRoleRename('${rid}')"
              aria-label="點擊直接修改「${escapeHtml(role.name)}」名稱" title="點擊直接改名"
              class="rb-role-name-trigger w-full">
              <span class="truncate">${escapeHtml(role.name)}</span>
              <svg class="w-3 h-3 shrink-0 opacity-65" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z" />
              </svg>
            </button>
          </div>
        `;
      }).join('');

      syncNavProviderUI();
      if (editingRoleId) {
        requestAnimationFrame(() => {
          const inp = document.getElementById(`roleInlineInput_${editingRoleId}`);
          if (inp) {
            inp.focus();
            inp.select();
          }
        });
      }
    }

    function openRoleSwitcherPopover(isOnboarding) {
      editingRoleId = null;
      renderRoleSwitcherPopover(Boolean(isOnboarding));
      openCustomDropdown('roleSwitcher');
    }

    function toggleRoleSwitcherPopover() {
      const menu = document.getElementById('roleSwitcherPopover');
      const willOpen = menu ? !menu.classList.contains('is-open') : false;
      if (willOpen) {
        editingRoleId = null;
        renderRoleSwitcherPopover(false);
      } else {
        editingRoleId = null;
      }
      toggleCustomDropdown('roleSwitcher');
    }

    function selectRole(roleId) {
      if (roleId !== 'p1' && roleId !== 'p2') return;
      const changed = state.activeRoleId !== roleId;
      editingRoleId = null;
      state.activeRoleId = roleId;
      saveRoleForRoom(state.roomId, roleId);
      syncActiveRoleHeaderUI();
      renderRoleSwitcherPopover(false);

      const cardEl = document.querySelector(`#roleCardsGrid .rb-role-card[data-role-id="${roleId}"]`);
      if (cardEl) playMicroMotion('optical-release', cardEl);

      if (changed) {
        renderSpotList();
        renderPreview({ skipCarouselSync: true });
      }
    }

    function startInlineRoleRename(roleId) {
      if (roleId !== 'p1' && roleId !== 'p2') return;
      // 點擊名字直接改名：若該角色尚未選中，先一併切換為該身分再立即進入原地輸入態
      if (state.activeRoleId !== roleId) {
        state.activeRoleId = roleId;
        saveRoleForRoom(state.roomId, roleId);
        syncActiveRoleHeaderUI();
        renderSpotList();
        renderPreview({ skipCarouselSync: true });
      }
      editingRoleId = roleId;
      renderRoleSwitcherPopover(false);
    }

    function cancelInlineRoleRename() {
      editingRoleId = null;
      renderRoleSwitcherPopover(false);
    }

    function confirmInlineRoleRename(e, roleId) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      if (roleId !== 'p1' && roleId !== 'p2') return;
      const inp = document.getElementById(`roleInlineInput_${roleId}`);
      const nextName = inp ? inp.value.trim() : '';
      if (!nextName) {
        if (inp) triggerShake(inp);
        return;
      }

      const prevName = getRoleObj(roleId).name;
      if (!state.roles) state.roles = normalizeRoomRoles(null, state.spots);
      state.roles[roleId] = { name: nextName, color: ROLE_META[roleId].color };

      // 同步將舊版字串鍵平滑升級為角色 ID 鍵，確保全站票數即時換名不遺失
      (state.spots || []).forEach((spot) => {
        if (!spot || !spot.voters || typeof spot.voters !== 'object') return;
        let matchedLegacy = false;
        Object.entries(spot.voters).forEach(([k, v]) => {
          if (k !== 'p1' && k !== 'p2' && String(v || '').trim() === prevName) {
            delete spot.voters[k];
            matchedLegacy = true;
          }
        });
        if (spot.voters[roleId] || matchedLegacy) {
          spot.voters[roleId] = nextName;
        }
      });

      editingRoleId = null;
      saveRoleForRoom(state.roomId, roleId);
      syncActiveRoleHeaderUI();
      if (db && state.roomId) {
        db.ref(`rooms/${state.roomId}/roles/${roleId}/name`).set(nextName).catch(() => {});
      }
      saveState();
      renderAll();
      renderRoleSwitcherPopover(false);
      showStatusPill(`已更名為「${nextName}」`, 1450, 'ok');
    }

    function openNicknameModal() {
      openRoleSwitcherPopover(false);
    }

    function quickSwitchNickname(name) {
      const clean = String(name || '').trim();
      if (!clean) return;
      const activeId = getActiveRoleId();
      if (!state.roles) state.roles = normalizeRoomRoles(null, state.spots);
      state.roles[activeId] = { name: clean, color: ROLE_META[activeId].color };
      saveRoleForRoom(state.roomId, activeId);
      syncActiveRoleHeaderUI();
      closeNicknameModal();
      saveState();
      renderAll();
      showStatusPill(`已更名為「${clean}」`, 1450, 'ok');
    }

    function closeNicknameModal() {
      const modal = document.getElementById('nicknameModal');
      if (!modal) return;
      closeUnifiedModal(modal);
    }

    function saveNickname(e) {
      e.preventDefault();
      const input = document.getElementById('nicknameInput');
      const val = input ? input.value.trim() : '';
      if (!val) return;
      quickSwitchNickname(val);
    }

    let lastResizeWindowWidth = window.innerWidth;
    let lastResizeWindowHeight = window.innerHeight;
    let cachedSafeAreaBottomPx = 0;
    let mapInvalidateTimer = null;

    function refreshSafeAreaBottomPx() {
      try {
        const probe = document.createElement('div');
        probe.style.cssText = 'position:fixed;bottom:0;height:env(safe-area-inset-bottom,0px);width:0;pointer-events:none;visibility:hidden;';
        document.body.appendChild(probe);
        const px = Math.max(0, Math.round(probe.getBoundingClientRect().height || 0));
        probe.remove();
        cachedSafeAreaBottomPx = px;
      } catch (e) {
        cachedSafeAreaBottomPx = 0;
      }
      return cachedSafeAreaBottomPx;
    }

    function isAnyModalCurrentlyOpen() {
      return ['spotModal', 'shareQuickImportModal', 'navProviderPromptModal'].some((id) => {
        const el = document.getElementById(id);
        return el && el.classList.contains('is-open');
      });
    }

    function handleViewportLayoutRefresh(forceRecalc) {
      const curW = window.innerWidth;
      const curH = window.innerHeight;
      const widthChanged = Math.abs(curW - lastResizeWindowWidth) > 2;
      const largeHeightChanged = Math.abs(curH - lastResizeWindowHeight) > 120;

      // Safari 底部網址列縮放防跳動：僅於寬度改變或高度變動超過 120px（如螢幕旋轉）時才重算抽屜錨點
      if (!forceRecalc && !widthChanged && !largeHeightChanged) {
        return;
      }

      // 過濾手機軟鍵盤彈出/收合造成的純高度 resize，避免背景重繪地圖與元件導致輸入框彈窗閃爍
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      const isEditingInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';
      if (!forceRecalc && !widthChanged && (isAnyModalCurrentlyOpen() || isEditingInput)) {
        return;
      }

      lastResizeWindowWidth = curW;
      lastResizeWindowHeight = curH;

      syncAllSegmentedIndicators();
      positionStatusMicroPill();
      if (detailCarousel) detailCarousel.refreshMetrics();
      if ((forceRecalc || widthChanged) && (gmapInstance || mapInstance)) {
        if (mapInvalidateTimer) clearTimeout(mapInvalidateTimer);
        mapInvalidateTimer = setTimeout(() => {
          invalidateInteractiveMapSize();
        }, 120);
      }
    }

    window.addEventListener('resize', () => handleViewportLayoutRefresh(false));
    window.addEventListener('orientationchange', () => {
      setTimeout(() => handleViewportLayoutRefresh(true), 120);
    });


    // ==========================================
    // 11. 統一動態引擎、點開式氣泡、無冷啟動彈窗與頂部淺色液態玻璃微狀態膠囊
    // ==========================================
    let lastSpotListSignature = '';
    let lastRenderedSpotIdSet = new Set();
    let lastRenderedCommentMeta = { spotId: '', count: 0 };
    let pendingFlipReorder = null;
    let deferMapPanForModalClose = false;
    let postModalRenderTimer = null;
    let postModalAfterCloseTimer = null;

    function schedulePostModalRender(options) {
      const opts = options || {};
      if (postModalRenderTimer) clearTimeout(postModalRenderTimer);
      if (postModalAfterCloseTimer) clearTimeout(postModalAfterCloseTimer);

      deferMapPanForModalClose = true;
      renderAll();
      deferMapPanForModalClose = false;

      postModalAfterCloseTimer = setTimeout(() => {
        postModalAfterCloseTimer = null;
        if (typeof opts.afterClose === 'function') {
          opts.afterClose();
        } else {
          const targetSpot = state.spots.find(s => s.id === (opts.scrollToSpotId || state.selectedId));
          if (targetSpot) {
            if (isMobileSheetViewport() && getMobileSheetDetent() === 'peek') {
              setMobileSheetDetent('half', { pane: 'list', recenterMap: false });
            }
            focusSpotPairOnActiveMap(targetSpot, isMobileSheetViewport() ? 'half' : undefined);
            if (isMobileSheetViewport()) {
              scrollMobileListToSpot(targetSpot.id, true);
            }
          }
        }
        if (opts.toastMessage) {
          showStatusPill(opts.toastMessage);
        }
      }, 240);
    }

    function captureReorderFlip(movedSpotId, direction) {
      const spotRects = new Map();
      const listEl = document.getElementById('spotList');
      if (listEl) {
        listEl.querySelectorAll('[data-spot-id]').forEach((node) => {
          const id = node.getAttribute('data-spot-id');
          if (id) spotRects.set(id, node.getBoundingClientRect());
        });
      }
      const timelineRects = new Map();
      const timelineEl = document.getElementById('routeTimeline');
      if (timelineEl) {
        timelineEl.querySelectorAll('[data-timeline-id]').forEach((node) => {
          const id = node.getAttribute('data-timeline-id');
          if (id) timelineRects.set(id, node.getBoundingClientRect());
        });
      }
      pendingFlipReorder = {
        spotRects,
        timelineRects,
        movedSpotId: movedSpotId || null,
        direction: direction || 0
      };
    }

    function playFlipReorder(container, selector, attrName, oldRects, movedSpotId, highlightChildSelector, moveDirection) {
      if (!container || !oldRects || oldRects.size === 0) return;
      const rowMap = new Map();
      const firstTopMap = new Map();
      container.querySelectorAll(selector).forEach((el) => {
        const id = el.getAttribute(attrName);
        if (!id) return;
        const prev = oldRects.get(id);
        if (prev && typeof prev.top === 'number') {
          rowMap.set(id, el);
          firstTopMap.set(id, prev.top);
        }
      });
      runFlipTransition(rowMap, firstTopMap, {
        primaryId: movedSpotId,
        direction: moveDirection || 0
      });
    }

    function playDirectionalOrderAnim(el, direction) {
      if (!el || !direction) return;
      playMicroMotion('badge-roll', el, { direction });
    }

    // ==========================================
    // 11.2 本機行程櫃（Trip Cabinet）＋ 編輯區 / 歷史回憶（>30天）唯讀懷舊模式
    // ==========================================
    const CABINET_STORAGE_KEY = 'date_map_cabinet_v1';
    const MEMORY_ARCHIVE_DAYS = 30;

    function parseLocalDateMidnight(dateStr) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
      const [y, m, d] = dateStr.split('-').map(Number);
      return new Date(y, m - 1, d, 0, 0, 0, 0);
    }

    function getDaysDiffFromToday(dateStr) {
      const target = parseLocalDateMidnight(dateStr);
      if (!target) return 0;
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      return Math.round((today.getTime() - target.getTime()) / 86400000); // >0 表示過去幾天；<0 表示倒數幾天
    }

    function isTripMemoryArchived(dateStr) {
      return getDaysDiffFromToday(dateStr) > MEMORY_ARCHIVE_DAYS;
    }

    function isMemoryReadOnly() {
      return isTripMemoryArchived(state.plannedDate) && !state.memoryEditUnlocked;
    }

    function syncMemoryModeUI() {
      const archived = isTripMemoryArchived(state.plannedDate);
      const readOnly = archived && !state.memoryEditUnlocked;
      document.body.classList.toggle('is-memory-mode', readOnly);

      const unlockWrap = document.getElementById('memoryUnlockWrap');
      const unlockBtn = document.getElementById('memoryUnlockBtn');
      if (unlockWrap) unlockWrap.classList.toggle('hidden', !archived);
      if (unlockBtn) {
        unlockBtn.textContent = state.memoryEditUnlocked ? '恢復唯讀回憶檢視' : '暫時解鎖編輯';
      }
    }

    function toggleMemoryEditUnlock() {
      if (!isTripMemoryArchived(state.plannedDate)) return;
      state.memoryEditUnlocked = !state.memoryEditUnlocked;
      syncMemoryModeUI();
      showStatusPill(
        state.memoryEditUnlocked ? '已暫時解鎖回憶行程編輯' : '已恢復回憶唯讀檢視',
        1500,
        'ok'
      );
    }

    function deriveCurrentTripTitle() {
      const spots = Array.isArray(state.spots) ? state.spots : [];
      const cityRe = /(臺北|台北|新北|桃園|臺中|台中|臺南|台南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|臺東|台東|澎湖|金門|連江)/;
      const freq = new Map();
      spots.forEach((s) => {
        const m = String((s && s.address) || '').match(cityRe);
        if (m) {
          const city = m[1].replace(/^臺/, '台');
          freq.set(city, (freq.get(city) || 0) + 1);
        }
      });
      let topCity = '';
      let topCnt = 0;
      freq.forEach((cnt, name) => {
        if (cnt > topCnt) { topCnt = cnt; topCity = name; }
      });
      if (topCity) return `${topCity}約會`;
      if (spots.length > 0 && spots[0].name) return String(spots[0].name).slice(0, 12);
      return '約會行程';
    }

    function loadTripCabinet() {
      try {
        const raw = safeGetStorage(CABINET_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((x) => x && x.roomId) : [];
      } catch {
        return [];
      }
    }

    function saveTripCabinet(list) {
      try {
        safeSetStorage(CABINET_STORAGE_KEY, JSON.stringify((list || []).slice(0, 40)));
      } catch {}
    }

    function upsertCabinetRecord() {
      if (!state.roomId) return;
      const list = loadTripCabinet();
      const idx = list.findIndex((item) => item.roomId === state.roomId);
      const nextRec = {
        roomId: state.roomId,
        title: getCurrentRoomName(),
        date: state.plannedDate || getLocalDateString(),
        spotCount: Array.isArray(state.spots) ? state.spots.length : 0,
        lastVisited: Date.now()
      };
      if (idx >= 0) {
        list[idx] = { ...list[idx], ...nextRec };
      } else {
        list.unshift(nextRec);
      }
      list.sort((a, b) => (b.lastVisited || 0) - (a.lastVisited || 0));
      saveTripCabinet(list);
    }

    function removeCabinetRecord(roomId) {
      if (!roomId) return;
      const list = loadTripCabinet().filter((item) => item.roomId !== roomId);
      saveTripCabinet(list);
      renderTripCabinetPopover();
      showStatusPill(`已從本機行程櫃移除 #${roomId}`, 1450, 'neutral');
    }

    function formatCabinetDateTag(dateStr) {
      const daysPast = getDaysDiffFromToday(dateStr);
      if (daysPast < 0) return `倒數 ${Math.abs(daysPast)} 天`;
      if (daysPast === 0) return '就是今天';
      if (daysPast <= MEMORY_ARCHIVE_DAYS) return `${daysPast} 天前`;
      return `${daysPast} 天前`;
    }

    function renderTripCabinetPopover() {
      const container = document.getElementById('tripCabinetList');
      if (!container) return;
      upsertCabinetRecord();
      const list = loadTripCabinet();
      const editable = list.filter((rec) => !isTripMemoryArchived(rec.date));
      const memories = list.filter((rec) => isTripMemoryArchived(rec.date));

      const renderRow = (rec, isMem) => {
        const isCurrent = rec.roomId === state.roomId;
        const dateTag = formatCabinetDateTag(rec.date);
        return `
          <div class="rb-cabinet-row ${isCurrent ? 'is-active' : ''} ${isMem ? 'is-memory' : ''}"
            data-cabinet-room="${escapeHtml(rec.roomId)}"
            onclick="switchToRoom('${escapeHtml(rec.roomId)}')">
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="text-xs font-bold text-[var(--ink-primary)] truncate">${escapeHtml(rec.title || '約會行程')}</span>
                <span class="text-[10px] font-mono font-semibold text-[var(--ink-muted)] shrink-0">#${escapeHtml(rec.roomId)}</span>
              </div>
              <div class="flex items-center gap-1.5 mt-0.5 text-[10.5px] text-[var(--ink-secondary)] tabular-nums">
                <span>${escapeHtml(rec.date || '')}</span>
                <span class="opacity-40">·</span>
                <span class="${isMem ? 'text-[#9A5F21] font-semibold' : ''}">${escapeHtml(dateTag)}</span>
                <span class="opacity-40">·</span>
                <span>${Number(rec.spotCount) || 0} 站</span>
              </div>
            </div>
            ${!isCurrent ? `
              <button type="button" onclick="event.stopPropagation(); removeCabinetRecord('${escapeHtml(rec.roomId)}')"
                aria-label="從本機清單移除 ${escapeHtml(rec.roomId)}" title="僅從本機清單移除（不影響雲端原房間）"
                class="rb-btn rb-ghost-icon-btn w-6 h-6 shrink-0">
                <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
              </button>
            ` : '<span class="text-[10px] font-bold text-[var(--accent-primary)] shrink-0 px-1">目前</span>'}
          </div>
        `;
      };

      let html = '';
      if (editable.length > 0) {
        html += `
          <div data-cabinet-section="editable">
            <div class="rb-cabinet-section-label">
              <span>編輯區</span>
              <span>${editable.length} 筆</span>
            </div>
            <div class="rb-cabinet-list">${editable.map((r) => renderRow(r, false)).join('')}</div>
          </div>
        `;
      }
      if (memories.length > 0) {
        html += `
          <div data-cabinet-section="memory">
            <div class="rb-cabinet-section-label">
              <span class="text-[#9A5F21]">歷史回憶（超過 30 天）</span>
              <span class="text-[#9A5F21]">${memories.length} 筆</span>
            </div>
            <div class="rb-cabinet-list">${memories.map((r) => renderRow(r, true)).join('')}</div>
          </div>
        `;
      }
      if (!html) {
        html = '<p class="text-xs text-[var(--ink-muted)] text-center py-2">尚無行程紀錄</p>';
      }
      container.innerHTML = html;
      syncMemoryModeUI();
    }

    function extractRoomCodeFromInput(raw) {
      const str = String(raw || '').trim();
      if (!str) return '';
      const urlMatch = str.match(/[?&]room=([a-zA-Z0-9]{4,12})/i);
      if (urlMatch) return urlMatch[1].toUpperCase();
      const cleaned = str.replace(/^#/, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      return cleaned.length >= 4 && cleaned.length <= 12 ? cleaned : '';
    }

    function toggleJoinRoomInlineBox() {
      const box = document.getElementById('joinRoomInlineBox');
      const inp = document.getElementById('joinRoomInput');
      if (!box) return;
      const willShow = box.classList.contains('hidden');
      box.classList.toggle('hidden', !willShow);
      if (willShow && inp) {
        inp.value = '';
        requestAnimationFrame(() => inp.focus());
      }
    }

    function handleJoinRoomSubmit(e) {
      if (e && typeof e.preventDefault === 'function') e.preventDefault();
      const inp = document.getElementById('joinRoomInput');
      const code = extractRoomCodeFromInput(inp ? inp.value : '');
      if (!code) {
        if (inp) triggerShake(inp);
        showStatusPill('請輸入 6 碼房號或完整分享連結', 1600, 'warn');
        return;
      }
      switchToRoom(code);
    }

    function switchToRoom(targetRoomId, options) {
      const cleanRoom = extractRoomCodeFromInput(targetRoomId);
      if (!cleanRoom) return;
      if (cleanRoom === state.roomId) {
        closeAllCustomDropdowns();
        return;
      }
      if (db && state.roomId) {
        try { db.ref(`rooms/${state.roomId}`).off(); } catch (e) {}
      }

      resetBackgroundSyncTracker();
      state.roomId = cleanRoom;
      state.roomName = '';
      state.memoryEditUnlocked = false;
      state.selectedId = null;
      lastFocusedSpotId = null;
      lastOrderBeforeOptimize = null;
      previewWeeklyDrawerOpen = false;
      rememberRoomCode(cleanRoom);

      const rcEl = document.getElementById('roomCodeDisplay');
      if (rcEl) rcEl.textContent = cleanRoom;
      const syncRoomEl = document.getElementById('syncStatusRoomCode');
      if (syncRoomEl) syncRoomEl.textContent = cleanRoom;

      try {
        const params = new URLSearchParams(window.location.search);
        params.set('room', cleanRoom);
        window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
      } catch (e) {}

      const localSaved = safeGetStorage(`dp_room_${cleanRoom}`);
      let loadedRoles = null;
      if (localSaved) {
        try {
          const parsed = JSON.parse(localSaved);
          state.spots = Array.isArray(parsed.spots) ? parsed.spots : [];
          state.roomName = typeof parsed.roomName === 'string' ? parsed.roomName.trim() : '';
          state.travelMode = parsed.travelMode || 'transit';
          state.plannedDate = parsed.plannedDate || getLocalDateString();
          if (parsed.roles) loadedRoles = parsed.roles;
        } catch {
          state.spots = [];
          state.roomName = '';
          state.plannedDate = getLocalDateString();
        }
      } else {
        state.spots = [];
        state.roomName = '';
        state.plannedDate = getLocalDateString();
      }
      state.roles = normalizeRoomRoles(loadedRoles, state.spots);
      const savedRole = readSavedRoleForRoom(cleanRoom);
      state.activeRoleId = savedRole || 'p1';
      if (state.spots.length > 0) state.selectedId = state.spots[0].id;

      closeAllCustomDropdowns();
      renderAll();
      connectFirebaseBackground(cleanRoom, { shouldPromptRoleOnFirstLoad: !savedRole });
      if (!options || !options.silent) {
        showStatusPill(`已切換至行程 #${cleanRoom}`, 1450, 'ok');
      }
    }

    function cloneTripAsNewRoom() {
      const sourceSpots = structuredClone(state.spots || []);
      const newRoom = Math.random().toString(36).substring(2, 8).toUpperCase();
      if (db && state.roomId) {
        try { db.ref(`rooms/${state.roomId}`).off(); } catch (e) {}
      }
      resetBackgroundSyncTracker();
      state.roomId = newRoom;
      state.roomName = '';
      state.plannedDate = getLocalDateString();
      state.memoryEditUnlocked = false;
      state.spots = sourceSpots.map((s, idx) => ({
        ...s,
        id: `spot-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`
      }));
      state.selectedId = state.spots.length > 0 ? state.spots[0].id : null;
      state.roles = {
        p1: { name: getRoleObj('p1').name, color: 'coral' },
        p2: { name: getRoleObj('p2').name, color: 'mist-blue' }
      };
      state.activeRoleId = 'p1';
      saveRoleForRoom(newRoom, 'p1');
      rolePromptShownForRoom = newRoom;
      lastFocusedSpotId = null;
      lastOrderBeforeOptimize = null;
      previewWeeklyDrawerOpen = false;
      rememberRoomCode(newRoom);

      const rcEl = document.getElementById('roomCodeDisplay');
      if (rcEl) rcEl.textContent = newRoom;
      const syncRoomEl = document.getElementById('syncStatusRoomCode');
      if (syncRoomEl) syncRoomEl.textContent = newRoom;

      try {
        const params = new URLSearchParams(window.location.search);
        params.set('room', newRoom);
        window.history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
      } catch (e) {}

      saveState();
      renderAll();
      connectFirebaseBackground(newRoom);
      showStatusPill(`已複製 ${state.spots.length} 站至新行程 #${newRoom}`, 1600, 'ok');
    }

    // ==========================================
    // 11.3 站點清單 grip 把手排序引擎（全域手勢互斥鎖 ＋ 固定覆蓋層浮空卡 ＋ 磁吸落槽）
    // ==========================================
    function reorderIncludedByIds(orderedIncludedIds) {
      if (!Array.isArray(orderedIncludedIds) || orderedIncludedIds.length < 2) return false;
      const byId = new Map();
      (state.spots || []).forEach((s) => { if (s && s.checked) byId.set(s.id, s); });
      const newIncluded = orderedIncludedIds.map((id) => byId.get(id)).filter(Boolean);
      if (newIncluded.length !== byId.size) return false;

      const prevOrder = state.spots.filter((s) => s && s.checked).map((s) => s.id).join('|');
      const nextOrder = newIncluded.map((s) => s.id).join('|');
      if (prevOrder === nextOrder) return false;

      const candidates = state.spots.filter((s) => s && !s.checked);
      state.spots = [...newIncluded, ...candidates];
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      renderAll();
      saveState();
      return true;
    }

    function initAccordionDragReorder() {
      const listEl = document.getElementById('spotList');
      if (!listEl || listEl.dataset.accordionBound === '1') return;
      listEl.dataset.accordionBound = '1';

      const TRACK_PAD_PX = 10;
      const TRAY_HEADER_H = 46;
      const TRAY_PAD_BOTTOM = 12;
      const TRAY_OVER_MAX_PX = 12;
      const EDGE_ZONE_PX = 55;
      const EDGE_MAX_STEP_PX = 11;
      const SWAP_UNLOCK_PX = 6;
      const FLOAT_SCALE = 1.035;
      const LAND_SNAP_PX = 2;
      const SNAP_NEAR_PX = 22;
      const TILT_MAX_DEG = 1.2;
      const LAND_COMPRESS_MS = 220;
      const LAND_SWEEP_MS = 280;
      const LAND_HOLD_MS = 220;
      const SHOCK_TOTAL_MS = 180;
      const SHOCK_PUSH_MS = 45;
      const SHOCK_PX = 2.5;
      const ARM_HOLD_MS = 175;
      const ARM_CANCEL_PX = 6;
      const isIOSDevice = /iPhone|iPad|iPod/i.test((typeof navigator !== 'undefined' && navigator.userAgent) || '');
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

      // 高剛性阻尼彈簧：放手後承接垂直初速吸入凹槽
      const settleSpring = createSpringDriver({
        stiffness: 520,
        damping: 40,
        mass: 1,
        maxVelocityPxPerSec: 2600,
        settlePosEps: 0.3,
        settleVelEps: 0.02,
        tailDownshiftVelPxPerSec: 40,
        motionToken: 'sort-settle'
      });
      const velTracker = createVelocityTracker({ maxSamples: 4, maxAgeMs: 50 });

      let session = null;
      let phase = 'idle'; // idle | dragging | settling | workbench
      let workbenchOrigIds = null;
      let workbenchScroller = null;
      let workbenchMarkerEl = null;
      let workbenchFitsViewport = true;
      let floatLayer = null;
      let floatCard = null;
      let floatBody = null;
      let floatBadge = null;
      let edgeRaf = 0;
      let settleTimer = null;
      let landFallbackTimer = null;
      let bloomTimer = null;
      let shockAnims = [];
      let lastScroller = null;
      let tiltTimer = null;
      let outsideTap = null;
      let suppressOutsideClickTimer = null;
      let suppressOutsideClick = false;

      const getAllSpotRows = () => Array.from(listEl.querySelectorAll(':scope > [data-spot-id]'));
      const getIncludedRows = () => Array.from(listEl.querySelectorAll(':scope > [data-spot-section="included"]'));
      const getCurrentIncludedIds = () => getIncludedRows().map((r) => r.getAttribute('data-spot-id')).filter(Boolean);
      const isOrderDirtyFromWorkbench = () => {
        if (!Array.isArray(workbenchOrigIds)) return false;
        const cur = getCurrentIncludedIds();
        if (cur.length !== workbenchOrigIds.length) return true;
        return cur.some((id, idx) => id !== workbenchOrigIds[idx]);
      };

      // ---------- 幾何：解析式槽位座標（避免讀取 FLIP 動畫中失真的 rect） ----------
      const findScroller = () => {
        if (isMobileSheetViewport()) {
          const sb = document.getElementById('mobileSheetScrollBody');
          if (sb && sb.clientHeight > 0) return { el: sb, isDoc: false };
        }
        let el = listEl;
        while (el && el !== document.body && el !== document.documentElement) {
          const oy = window.getComputedStyle(el).overflowY;
          if ((oy === 'auto' || oy === 'scroll') && el.clientHeight > 0) return { el, isDoc: false };
          el = el.parentElement;
        }
        return { el: document.scrollingElement || document.documentElement, isDoc: true };
      };
      const scrollerTopOf = (sc) => (sc.isDoc ? 0 : sc.el.getBoundingClientRect().top);

      // Y 軌道安全邊界：標題列下緣 +10px 至可視底界 -10px
      const computeTrack = (sc) => {
        const r = sc.isDoc ? { top: 0, bottom: window.innerHeight } : sc.el.getBoundingClientRect();
        let top = r.top;
        if (isMobileSheetViewport()) {
          const hdl = document.getElementById('mobileSheetHandle');
          if (hdl) top = Math.max(top, hdl.getBoundingClientRect().bottom);
        }
        return {
          top: top + TRACK_PAD_PX,
          bottom: Math.min(r.bottom, window.innerHeight) - TRACK_PAD_PX
        };
      };

      const measureGeometry = (s) => {
        const rows = getIncludedRows();
        const r0 = rows[0].getBoundingClientRect();
        const r1 = rows[1].getBoundingClientRect();
        s.count = rows.length;
        s.rowH = r0.height;
        s.pitch = Math.max(1, r1.top - r0.top);
        s.scTop = scrollerTopOf(s.sc);
        s.contentTop0 = r0.top - s.scTop + s.sc.el.scrollTop;
        s.curIdx = rows.indexOf(s.rowEl);
      };
      const slotCenterOf = (s, idx) => s.scTop - s.sc.el.scrollTop + s.contentTop0 + idx * s.pitch + s.rowH / 2;

      // 托盤真實上緣／下緣（視口座標）
      const trayTopViewportOf = (s) => (slotCenterOf(s, 0) - s.rowH / 2 - TRAY_HEADER_H);
      const trayBottomViewportOf = (s) => (slotCenterOf(s, s.count - 1) + s.rowH / 2 + TRAY_PAD_BOTTOM);

      // ---------- 純 GPU FLIP 群組動畫（零重排） ----------
      const playFlip = (rows, firstTopMap, durationMs) => {
        if (!rows || !firstTopMap || firstTopMap.size === 0 || prefersReducedMotion()) return;
        const dur = durationMs || 280;
        rows.forEach((row) => {
          const sid = row.getAttribute('data-spot-id');
          if (!sid || !firstTopMap.has(sid) || typeof row.animate !== 'function') return;
          const deltaY = firstTopMap.get(sid) - row.getBoundingClientRect().top;
          if (Math.abs(deltaY) < 0.8) return;
          row.getAnimations().forEach((a) => a.cancel());
          row.animate(
            [
              { transform: `translate3d(0, ${deltaY.toFixed(1)}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' }
            ],
            { duration: dur, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        });
      };

      const currentTranslateY = (el) => {
        const t = window.getComputedStyle(el).transform;
        if (!t || t === 'none') return 0;
        try { return new DOMMatrixReadOnly(t).m42 || 0; } catch (_) { return 0; }
      };

      // ---------- 固定覆蓋層浮空卡 ----------
      const buildFloatLayer = (s, rowRect) => {
        const titleEl = s.rowEl.querySelector('h3');
        const titleText = titleEl ? titleEl.textContent.trim() : '';
        const layer = document.createElement('div');
        layer.className = 'rb-sort-float-layer';
        layer.setAttribute('aria-hidden', 'true');
        layer.innerHTML = `<div class="rb-sort-float-card"><div class="rb-sort-float-body"><span class="rb-sort-float-badge">#${s.curIdx + 1}</span><span class="rb-sort-float-title">${escapeHtml(titleText)}</span><span class="rb-sort-float-grip">${renderIcon('grip', 'w-4 h-4 shrink-0')}</span><span class="rb-sort-float-sweep"></span></div></div>`;
        document.body.appendChild(layer);
        floatLayer = layer;
        floatCard = layer.firstElementChild;
        floatBody = floatCard.firstElementChild;
        floatBadge = floatBody.firstElementChild;
        floatCard.style.left = `${rowRect.left}px`;
        floatCard.style.width = `${rowRect.width}px`;
        floatCard.style.height = `${s.rowH}px`;
      };
      const removeFloatLayer = (animate) => {
        const layer = floatLayer;
        floatLayer = floatCard = floatBody = floatBadge = null;
        if (!layer) return;
        if (animate && typeof layer.animate === 'function' && !prefersReducedMotion()) {
          layer.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: 'ease-out', fill: 'forwards' });
          setTimeout(() => layer.remove(), 140);
        } else {
          layer.remove();
        }
      };
      const setFloatCenter = (s, center) => {
        if (!floatCard) return;
        floatCard.style.transform = `translate3d(0, ${(center - s.rowH / 2).toFixed(1)}px, 0)`;
      };

      // 雙重物理界線：
      // 1. 軟界線鎖在托盤首末站 [minSlotCenter, maxSlotCenter]（並夾於可視軌道 [hardLo, hardHi]）
      // 2. 手指拖出托盤外時套用對數橡皮筋阻力（最多溢界 ±12px），徹底杜絕飛出托盤破圖
      const updateFloat = (s) => {
        const half = (s.rowH * FLOAT_SCALE) / 2;
        const hardLo = s.trackTop + half;
        const hardHi = Math.max(hardLo, s.trackBottom - half);
        const minSlotC = slotCenterOf(s, 0);
        const maxSlotC = slotCenterOf(s, s.count - 1);
        const softLo = clamp(minSlotC, hardLo, hardHi);
        const softHi = clamp(maxSlotC, softLo, hardHi);
        const rawCenter = s.fingerY + s.residual;

        let nextCenter = rawCenter;
        if (rawCenter < softLo) {
          const damped = Math.max(-TRAY_OVER_MAX_PX, applyRubberBand(rawCenter - softLo, 0.04));
          nextCenter = Math.max(hardLo, softLo + damped);
        } else if (rawCenter > softHi) {
          const damped = Math.min(TRAY_OVER_MAX_PX, applyRubberBand(rawCenter - softHi, 0.04));
          nextCenter = Math.min(hardHi, softHi + damped);
        }

        s.floatCenter = nextCenter;
        setFloatCenter(s, s.floatCenter);

        const near = s.swapUnlocked && Math.abs(s.floatCenter - slotCenterOf(s, s.curIdx)) < SNAP_NEAR_PX;
        if (near !== s.isSnap) {
          s.isSnap = near;
          s.rowEl.classList.toggle('is-snap', near);
        }
      };

      // ---------- 會說話的動態落點槽 ----------
      const capSortName = (raw) => {
        const head = String(raw || '').split(/\s+[-–—]\s*|\s*[-–—]\s+|[｜|（(]/)[0].trim() || String(raw || '').trim();
        const chars = Array.from(head || '未命名地點');
        return chars.length > 8 ? `${chars.slice(0, 8).join('')}…` : chars.join('');
      };
      const ensureTroughLabel = (s) => {
        let label = s.rowEl.querySelector(':scope > .rb-sort-trough-label');
        if (!label) {
          label = document.createElement('span');
          label.className = 'rb-sort-trough-label';
          label.setAttribute('aria-hidden', 'true');
          s.rowEl.appendChild(label);
        }
        return label;
      };
      const updateTroughLabel = (s) => {
        const label = ensureTroughLabel(s);
        const moved = s.curIdx !== s.origIdx;
        let text;
        if (!moved) {
          text = `原位置 · #${s.curIdx + 1}`;
        } else {
          const rows = getIncludedRows();
          const prev = s.curIdx > 0 ? rows[s.curIdx - 1] : null;
          const h3 = prev ? prev.querySelector('h3') : null;
          const prevName = h3 ? capSortName(h3.getAttribute('title') || h3.textContent) : '';
          text = prev && prevName
            ? `移至第 ${s.curIdx + 1} 站 · 接在 ${prevName} 後`
            : `移至第 ${s.curIdx + 1} 站`;
        }
        if (label.textContent !== text) label.textContent = text;
        s.rowEl.classList.toggle('is-moved', moved);
      };

      const updateBadges = () => {
        getIncludedRows().forEach((r, i) => {
          const b = r.querySelector('[data-spot-order-badge]');
          if (b) b.textContent = `#${i + 1}`;
        });
        if (floatBadge && session) floatBadge.textContent = `#${session.curIdx + 1}`;
      };

      const updateTrayHeaderStatus = () => {
        const titleEl = document.querySelector('#sortTrayBackdrop .rb-sort-tray-title');
        if (!titleEl) return;
        const dirty = isOrderDirtyFromWorkbench();
        titleEl.textContent = dirty ? '調整順序 · 已變更' : '調整順序';
        titleEl.classList.toggle('is-dirty', dirty);
      };

      // ---------- 跨格讓位：解析式 FLIP ----------
      const moveSlot = (s, target) => {
        const rows = getIncludedRows();
        const cur = rows.indexOf(s.rowEl);
        if (cur < 0 || cur === target) return;
        const lo = Math.min(cur, target);
        const hi = Math.max(cur, target);
        const shifted = rows.slice(lo, hi + 1).filter((r) => r !== s.rowEl);
        const prevOffsets = shifted.map(currentTranslateY);
        const slotPrevOffset = currentTranslateY(s.rowEl);

        if (target < cur) listEl.insertBefore(s.rowEl, rows[target]);
        else listEl.insertBefore(s.rowEl, rows[target].nextSibling);
        s.curIdx = target;

        if (!prefersReducedMotion()) {
          const shift = target < cur ? -s.pitch : s.pitch;
          shifted.forEach((r, i) => {
            r.getAnimations().forEach((a) => a.cancel());
            r.animate(
              [
                { transform: `translate3d(0, ${(prevOffsets[i] + shift).toFixed(1)}px, 0)` },
                { transform: 'translate3d(0, 0, 0)' }
              ],
              { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
          });
          s.rowEl.getAnimations().forEach((a) => a.cancel());
          s.rowEl.animate(
            [
              { transform: `translate3d(0, ${(slotPrevOffset - (target - cur) * s.pitch).toFixed(1)}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' }
            ],
            { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
          );
        }
        updateBadges();
        updateTroughLabel(s);
        updateTrayHeaderStatus();
      };

      const syncSwap = (s, syncGesture) => {
        if (!s.swapUnlocked) return;
        const slot0Center = slotCenterOf(s, 0);
        const target = clamp(Math.round((s.floatCenter - slot0Center) / s.pitch), 0, s.count - 1);
        if (target === s.curIdx) return;
        moveSlot(s, target);
        triggerHaptic('tick', { syncGesture });
      };

      // ---------- 55px 邊緣智慧捲動（加裝托盤邊界鎖：僅長清單溢界時才捲動） ----------
      const stopEdge = () => {
        if (edgeRaf) {
          cancelAnimationFrame(edgeRaf);
          edgeRaf = 0;
        }
        if (session) {
          session.edgeLastTs = 0;
          session.virtualScroll = null;
        }
      };
      const edgeStep = (ts) => {
        edgeRaf = 0;
        const s = session;
        if (!s || phase !== 'dragging') return;
        const dt = Math.min(40, s.edgeLastTs ? ts - s.edgeLastTs : 16.7);
        s.edgeLastTs = ts;
        const y = s.fingerY;
        const topEdge = s.trackTop + EDGE_ZONE_PX;
        const botEdge = s.trackBottom - EDGE_ZONE_PX;
        let dir = 0;
        let ratio = 0;
        if (y < topEdge && trayTopViewportOf(s) < s.trackTop - 2) {
          dir = -1;
          ratio = clamp((topEdge - y) / EDGE_ZONE_PX, 0, 1);
        } else if (y > botEdge && trayBottomViewportOf(s) > s.trackBottom + 2) {
          dir = 1;
          ratio = clamp((y - botEdge) / EDGE_ZONE_PX, 0, 1);
        }
        if (!dir) {
          s.edgeLastTs = 0;
          s.virtualScroll = null;
          return;
        }
        const el = s.sc.el;
        if (s.virtualScroll == null) s.virtualScroll = el.scrollTop;
        const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
        const stepPx = ratio * ratio * EDGE_MAX_STEP_PX * (dt / 16.67);
        const nextV = clamp(s.virtualScroll + dir * stepPx, 0, maxScroll);
        const moved = nextV !== s.virtualScroll;
        s.virtualScroll = nextV;
        if (!moved) {
          s.edgeLastTs = 0;
          s.virtualScroll = null;
          return;
        }
        el.scrollTop = nextV;
        updateFloat(s);
        syncSwap(s, false);
        edgeRaf = requestAnimationFrame(edgeStep);
      };
      const ensureEdge = (s) => {
        if (edgeRaf) return;
        if (
          (s.fingerY < s.trackTop + EDGE_ZONE_PX && trayTopViewportOf(s) < s.trackTop - 2) ||
          (s.fingerY > s.trackBottom - EDGE_ZONE_PX && trayBottomViewportOf(s) > s.trackBottom + 2)
        ) {
          edgeRaf = requestAnimationFrame(edgeStep);
        }
      };

      // ---------- 0ms 可打斷：清空單次拖曳／落座殘留（保留托盤殼層） ----------
      const clearTransients = (keepFloat) => {
        settleSpring.stop();
        if (settleTimer) { clearTimeout(settleTimer); settleTimer = null; }
        if (landFallbackTimer) { clearTimeout(landFallbackTimer); landFallbackTimer = null; }
        if (bloomTimer) { clearTimeout(bloomTimer); bloomTimer = null; }
        if (edgeRaf) { cancelAnimationFrame(edgeRaf); edgeRaf = 0; }
        listEl.classList.remove('is-connectors-blooming');
        shockAnims.forEach((a) => { try { a.cancel(); } catch (_) {} });
        shockAnims = [];
        getAllSpotRows().forEach((r) => {
          if (typeof r.getAnimations === 'function') r.getAnimations().forEach((a) => a.cancel());
          r.style.transform = '';
        });
        if (tiltTimer) { clearTimeout(tiltTimer); tiltTimer = null; }
        listEl.querySelectorAll(':scope > .rb-sort-trough').forEach((r) => {
          r.classList.remove('lg-trough', 'rb-sort-trough', 'is-moved', 'is-snap');
          const lb = r.querySelector(':scope > .rb-sort-trough-label');
          if (lb) lb.remove();
        });
        if (!keepFloat) removeFloatLayer(false);
      };

      // 拖曳或落座期間鎖住原生捲動；進入 workbench 停留期若長清單需捲動，則放行原生垂直捲動
      const touchGuard = (e) => {
        if ((phase === 'dragging' || phase === 'settling') && e.cancelable) {
          e.preventDefault();
        }
      };
      listEl.addEventListener('touchmove', touchGuard, { passive: false });

      // 把手長按蓄力防誤觸（僅於一般清單模式使用；進入連續托盤後 0ms 即拖）
      let arm = null;
      const dropArm = () => {
        const a = arm;
        if (!a) return;
        arm = null;
        if (a.timer) clearTimeout(a.timer);
        a.rowEl.classList.remove('is-drag-arming');
      };

      // 最後防線：任何例外皆強制解鎖
      const hardUnlock = () => {
        const sc = (session && session.sc) || workbenchScroller || lastScroller;
        dropArm();
        clearTransients(false);
        removeTray();
        listEl.classList.remove('rb-sort-mode', 'is-workbench-idle', 'is-workbench-scrollable');
        document.body.classList.remove('is-sorting-spots');
        if (sc && sc.el) sc.el.style.overflowAnchor = '';
        session = null;
        workbenchOrigIds = null;
        workbenchScroller = null;
        workbenchMarkerEl = null;
        outsideTap = null;
        phase = 'idle';
        setReorderLock(false);
        setMotionBusy('accordion-drag', false);
      };

      // ---------- Z 軸環境壓光幕（純 GPU opacity 淡入，零雙層模糊、零抽屜 transform 衝突） ----------
      const ensureStageVeil = () => {
        const host = isMobileSheetViewport()
          ? document.getElementById('mobileSheetSurface')
          : listEl.parentElement;
        if (!host) return;
        let veil = document.getElementById('sortStageAmbientVeil');
        if (!veil) {
          veil = document.createElement('div');
          veil.id = 'sortStageAmbientVeil';
          veil.setAttribute('aria-hidden', 'true');
          host.insertBefore(veil, host.firstChild);
          requestAnimationFrame(() => veil.classList.add('is-visible'));
        } else {
          veil.classList.add('is-visible');
        }
      };
      const removeStageVeil = () => {
        const veil = document.getElementById('sortStageAmbientVeil');
        if (!veil) return;
        veil.classList.remove('is-visible');
        setTimeout(() => {
          if (veil.isConnected && !document.body.classList.contains('is-sorting-spots')) {
            veil.remove();
          }
        }, 240);
      };

      // ---------- 獨立浮起托盤（含左側標題 ＋ 右側輕量「完成」膠囊） ----------
      const ensureTray = () => {
        const rows = getIncludedRows();
        if (rows.length === 0) return;
        ensureStageVeil();
        let tray = document.getElementById('sortTrayBackdrop');
        if (!tray) {
          tray = document.createElement('div');
          tray.id = 'sortTrayBackdrop';
          tray.innerHTML = `<div class="rb-sort-tray-header"><span class="rb-sort-tray-title">調整順序</span><button type="button" id="sortTrayDoneBtn" class="rb-btn rb-sort-done-btn" aria-label="完成路線排序">完成</button></div>`;
          const doneBtn = tray.querySelector('#sortTrayDoneBtn');
          if (doneBtn) {
            doneBtn.addEventListener('pointerdown', (ev) => {
              ev.stopPropagation();
            });
            doneBtn.addEventListener('click', (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              triggerHaptic('snap', { syncGesture: true });
              exitWorkbench({ discard: false });
            });
          }
          listEl.insertBefore(tray, listEl.firstChild);
          requestAnimationFrame(() => tray.classList.add('is-visible'));
        }
        const listRect = listEl.getBoundingClientRect();
        const lastRect = rows[rows.length - 1].getBoundingClientRect();
        const height = Math.max(0, lastRect.bottom - listRect.top + listEl.scrollTop + TRAY_PAD_BOTTOM);
        tray.style.height = `${Math.round(height)}px`;
        updateTrayHeaderStatus();
      };
      const removeTray = () => {
        removeStageVeil();
        const tray = document.getElementById('sortTrayBackdrop');
        if (!tray) return;
        tray.style.display = 'none';
        tray.style.height = '0';
        tray.remove();
      };

      // ---------- 智慧進場框景：短清單完整入框零裁切，長清單貼合手指不溢空 ----------
      const frameTrayOnEnter = (sc, rowEl, fingerY, count) => {
        const track = computeTrack(sc);
        const rows = getIncludedRows();
        if (rows.length < 2) return;
        const r0 = rows[0].getBoundingClientRect();
        const rLast = rows[rows.length - 1].getBoundingClientRect();
        const rowRect = rowEl.getBoundingClientRect();
        const trayTopNow = r0.top - TRAY_HEADER_H;
        const trayBottomNow = rLast.bottom + TRAY_PAD_BOTTOM;
        const trayTotalH = trayBottomNow - trayTopNow;
        const availH = Math.max(120, track.bottom - track.top);
        const fits = trayTotalH <= (availH - 16);
        workbenchFitsViewport = fits;
        listEl.classList.toggle('is-workbench-scrollable', !fits);

        let deltaScroll = 0;
        if (fits) {
          // 短清單：優先靠近手指位置，但嚴格夾限讓整個托盤（含完成鈕與 #1～#N）100% 落在可視區內
          const rowCenterOffsetInTray = (rowRect.top + rowRect.height / 2) - trayTopNow;
          const minTrayTop = track.top + 8;
          const maxTrayTop = Math.max(minTrayTop, track.bottom - 8 - trayTotalH);
          const desiredTrayTop = clamp(fingerY - rowCenterOffsetInTray, minTrayTop, maxTrayTop);
          deltaScroll = trayTopNow - desiredTrayTop;
        } else {
          // 長清單：將被抓站點貼合手指 Y，但上下不留空洞
          const rawDelta = (rowRect.top + rowRect.height / 2) - fingerY;
          const nextTrayTop = trayTopNow - rawDelta;
          const nextTrayBottom = trayBottomNow - rawDelta;
          deltaScroll = rawDelta;
          if (nextTrayTop > track.top + 8) {
            deltaScroll = trayTopNow - (track.top + 8);
          } else if (nextTrayBottom < track.bottom - 8) {
            deltaScroll = trayBottomNow - (track.bottom - 8);
          }
        }

        if (Math.abs(deltaScroll) > 0.5) {
          const maxScroll = Math.max(0, sc.el.scrollHeight - sc.el.clientHeight);
          sc.el.scrollTop = clamp(sc.el.scrollTop + deltaScroll, 0, maxScroll);
        }
      };

      // ---------- 抓取：進入托盤（首次）或 0ms 連續接拖（托盤內） ----------
      const beginSession = (e, rowEl, opts) => {
        const options = opts || {};
        const incRowsProbe = getIncludedRows();
        if (incRowsProbe.length < 2) return;

        const wasCollapsed = listEl.classList.contains('rb-sort-mode');
        const prevScroller = (session && session.sc) || workbenchScroller || lastScroller;
        clearTransients(false);
        listEl.classList.remove('is-workbench-idle');

        const sc = wasCollapsed && prevScroller ? prevScroller : findScroller();
        lastScroller = sc;
        workbenchScroller = sc;

        setReorderLock(true);
        setMotionBusy('accordion-drag', true);

        let allRowsBefore = null;
        let firstTopMap = null;
        if (!wasCollapsed) {
          workbenchOrigIds = incRowsProbe.map((r) => r.getAttribute('data-spot-id')).filter(Boolean);
          const lastIncluded = incRowsProbe[incRowsProbe.length - 1];
          workbenchMarkerEl = lastIncluded ? lastIncluded.nextElementSibling : null;

          allRowsBefore = getAllSpotRows();
          firstTopMap = new Map();
          allRowsBefore.forEach((r) => {
            const sid = r.getAttribute('data-spot-id');
            if (sid) firstTopMap.set(sid, r.getBoundingClientRect().top);
          });
          sc.el.style.overflowAnchor = 'none';
          document.body.classList.add('is-sorting-spots');
          listEl.classList.add('rb-sort-mode');
        }
        rowEl.classList.add('lg-trough', 'rb-sort-trough');

        const lastIncludedNow = incRowsProbe[incRowsProbe.length - 1];
        const s = {
          pointerId: e.pointerId,
          rowEl,
          sc,
          origIds: incRowsProbe.map((r) => r.getAttribute('data-spot-id')),
          markerEl: lastIncludedNow ? lastIncludedNow.nextElementSibling : null,
          downY: e.clientY,
          fingerY: e.clientY,
          residual: 0,
          swapUnlocked: false,
          curIdx: 0,
          count: incRowsProbe.length,
          rowH: 48,
          pitch: 56,
          scTop: 0,
          contentTop0: 0,
          trackTop: 0,
          trackBottom: 0,
          floatCenter: e.clientY,
          edgeLastTs: 0,
          virtualScroll: null,
          origIdx: 0,
          isSnap: false
        };

        if (!wasCollapsed) {
          frameTrayOnEnter(sc, rowEl, e.clientY, incRowsProbe.length);
        }
        measureGeometry(s);
        ensureTray();
        const track = computeTrack(sc);
        s.trackTop = track.top;
        s.trackBottom = track.bottom;
        s.residual = slotCenterOf(s, s.curIdx) - e.clientY;
        if (Math.abs(s.residual) < 0.5) s.residual = 0;

        s.origIdx = s.curIdx;
        session = s;
        phase = 'dragging';
        ensureTroughLabel(s);
        updateTroughLabel(s);
        buildFloatLayer(s, rowEl.getBoundingClientRect());
        updateFloat(s);
        velTracker.reset(e.clientY, performance.now());

        if (allRowsBefore) playFlip(allRowsBefore, firstTopMap, 260);

        try { listEl.setPointerCapture(e.pointerId); } catch (_) {}
        triggerHaptic('snap', { syncGesture: Boolean(options.fromSyncGesture) });
      };

      // ---------- 單次放手落槽完畢 → 停留於連續排序工作台（phase = 'workbench'） ----------
      const settleIntoWorkbench = (s) => {
        if (!s || session !== s) return;
        clearTransients(false);
        try { listEl.releasePointerCapture(s.pointerId); } catch (_) {}
        session = null;
        phase = 'workbench';
        listEl.classList.add('is-workbench-idle');
        ensureTray();
      };

      // ---------- 雙軌退出工作台（完成鈕／點暗幕／Esc）→ 一次性展開並提交 Firebase ----------
      const exitWorkbench = (opts) => {
        const options = opts || {};
        const sc = (session && session.sc) || workbenchScroller || lastScroller;
        const activeRow = (session && session.rowEl) || getIncludedRows()[0] || null;
        dropArm();
        if (phase === 'idle' && !listEl.classList.contains('rb-sort-mode')) return;

        try {
          if (session) {
            try { listEl.releasePointerCapture(session.pointerId); } catch (_) {}
          }
          clearTransients(true);

          // 若要求放棄（如異常切房），還原進工作台前的原始順序
          if (options.discard && Array.isArray(workbenchOrigIds)) {
            const rowMap = new Map();
            getAllSpotRows().forEach((r) => rowMap.set(r.getAttribute('data-spot-id'), r));
            workbenchOrigIds.forEach((id) => {
              const r = rowMap.get(id);
              if (r) listEl.insertBefore(r, workbenchMarkerEl);
            });
            updateBadges();
          }

          const anchorCenterBefore = activeRow
            ? (activeRow.getBoundingClientRect().top + activeRow.getBoundingClientRect().height / 2)
            : null;
          const orderedIds = getCurrentIncludedIds();
          const firstTopMap = new Map();
          getAllSpotRows().forEach((r) => {
            const sid = r.getAttribute('data-spot-id');
            if (sid) firstTopMap.set(sid, r.getBoundingClientRect().top);
          });

          listEl.classList.add('is-connectors-blooming');
          listEl.classList.remove('rb-sort-mode', 'is-workbench-idle', 'is-workbench-scrollable');
          document.body.classList.remove('is-sorting-spots');
          removeTray();
          removeFloatLayer(true);
          setReorderLock(false);

          if (activeRow && anchorCenterBefore !== null && sc && sc.el) {
            const newRect = activeRow.getBoundingClientRect();
            const dCenter = (newRect.top + newRect.height / 2) - anchorCenterBefore;
            if (Math.abs(dCenter) > 0.5) sc.el.scrollTop = Math.max(0, sc.el.scrollTop + dCenter);
          }
          if (sc && sc.el) sc.el.style.overflowAnchor = '';

          session = null;
          workbenchOrigIds = null;
          workbenchScroller = null;
          workbenchMarkerEl = null;
          outsideTap = null;
          phase = 'idle';
          setMotionBusy('accordion-drag', false);

          const changed = !options.discard && reorderIncludedByIds(orderedIds);
          playFlip(getAllSpotRows(), firstTopMap, 320);

          bloomTimer = setTimeout(() => {
            bloomTimer = null;
            listEl.classList.remove('is-connectors-blooming');
          }, 55);

          if (changed) {
            showStatusPill('已更新站點順序並重算路線', 1450, 'ok');
          }
        } catch (err) {
          console.warn('連續排序工作台收尾失敗，已強制解鎖', err);
          hardUnlock();
        }
      };

      const cancelArm = () => {
        const a = arm;
        if (!a) return;
        dropArm();
      };

      const beginArm = (e, rowEl) => {
        if (getIncludedRows().length < 2) return;
        clearTransients(false);
        arm = {
          pointerId: e.pointerId,
          rowEl,
          startX: e.clientX,
          startY: e.clientY,
          lastY: e.clientY,
          timer: null
        };
        rowEl.classList.add('is-drag-arming');
        arm.timer = setTimeout(() => {
          const a = arm;
          if (!a) return;
          arm = null;
          a.timer = null;
          a.rowEl.classList.remove('is-drag-arming');
          if (!a.rowEl.isConnected || a.rowEl.getAttribute('data-spot-section') !== 'included') {
            return;
          }
          try {
            beginSession({ pointerId: a.pointerId, clientY: a.lastY }, a.rowEl, { fromSyncGesture: false });
          } catch (err) {
            console.warn('站點排序啟動失敗，已強制解鎖', err);
            hardUnlock();
          }
        }, ARM_HOLD_MS);
      };

      // 異常中斷（blur／頁面隱藏）：拖曳中退回本手起點再安全退出提交已排好的結果
      const interruptSession = () => {
        cancelArm();
        if (phase === 'idle' && !listEl.classList.contains('rb-sort-mode')) return;
        const s = session;
        if (s && phase === 'dragging') {
          const rowMap = new Map();
          getAllSpotRows().forEach((r) => rowMap.set(r.getAttribute('data-spot-id'), r));
          s.origIds.forEach((id) => {
            const r = rowMap.get(id);
            if (r) listEl.insertBefore(r, s.markerEl);
          });
          s.curIdx = s.origIds.indexOf(s.rowEl.getAttribute('data-spot-id'));
          updateBadges();
        }
        exitWorkbench({ discard: false });
      };

      // ---------- 著陸：落座壓縮 ＋ 高光掃過 ＋ 鄰居微震 → 停留於連續排序托盤 ----------
      const pushShock = (row, dir) => {
        if (!row || typeof row.animate !== 'function') return;
        shockAnims.push(row.animate(
          [
            { transform: 'translate3d(0, 0, 0)', offset: 0 },
            { transform: `translate3d(0, ${dir * SHOCK_PX}px, 0)`, offset: SHOCK_PUSH_MS / SHOCK_TOTAL_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            { transform: 'translate3d(0, 0, 0)', offset: 1 }
          ],
          { duration: SHOCK_TOTAL_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', composite: 'add' }
        ));
      };
      const onLand = (s) => {
        if (!isIOSDevice) triggerHaptic('damped', { syncGesture: false });
        s.rowEl.classList.remove('is-snap');
        if (!prefersReducedMotion()) {
          if (floatBody && typeof floatBody.animate === 'function') {
            floatBody.animate(
              [{ transform: `scale(${FLOAT_SCALE})` }, { transform: 'scale(0.985)' }, { transform: 'scale(1)' }],
              { duration: LAND_COMPRESS_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
            );
            const sweepEl = floatBody.querySelector('.rb-sort-float-sweep');
            if (sweepEl && typeof sweepEl.animate === 'function') {
              sweepEl.animate(
                [
                  { transform: 'translate3d(-115%, 0, 0)', opacity: 0.9 },
                  { transform: 'translate3d(115%, 0, 0)', opacity: 0 }
                ],
                { duration: LAND_SWEEP_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
              );
            }
          }
          const rows = getIncludedRows();
          const idx = rows.indexOf(s.rowEl);
          if (idx > 0) pushShock(rows[idx - 1], -1);
          if (idx >= 0 && idx < rows.length - 1) pushShock(rows[idx + 1], 1);
        }
        if (settleTimer) clearTimeout(settleTimer);
        settleTimer = setTimeout(() => {
          settleTimer = null;
          if (session === s) settleIntoWorkbench(s);
        }, LAND_HOLD_MS);
      };

      const onPointerDown = (e) => {
        if (e.button && e.button !== 0) return;
        if (isMemoryReadOnly()) return;

        const target = e.target;
        const grip = target && typeof target.closest === 'function' ? target.closest('[data-drag-grip]') : null;

        // 已在連續排序托盤內（workbench 或 settling）：0ms 立即接拖（短清單整條可拖；長清單把手 0ms 直拖、左側可捲動）
        if (phase === 'workbench' || phase === 'settling') {
          if (target && typeof target.closest === 'function' && target.closest('#sortTrayDoneBtn')) return;
          const rowEl = target && typeof target.closest === 'function' ? target.closest('[data-spot-id]') : null;
          if (!rowEl || rowEl.getAttribute('data-spot-section') !== 'included') return;
          if (!grip && !workbenchFitsViewport) {
            // 長清單中碰觸卡片左側本體：放行原生捲動，若蓄力 130ms 不動仍可拖起
            if (arm) return;
            e.stopPropagation();
            beginArm(e, rowEl);
            return;
          }
          e.stopPropagation();
          if (e.cancelable) e.preventDefault();
          try {
            beginSession(e, rowEl, { fromSyncGesture: true });
          } catch (err) {
            console.warn('連續排序接拖失敗，已強制解鎖', err);
            hardUnlock();
          }
          return;
        }

        // 一般清單模式：嚴格限定長按「≡」把手（175ms 蓄力防邊緣誤觸）
        if (!grip) return;
        e.stopPropagation();
        if (phase === 'dragging' || arm) return;
        if (e.cancelable) e.preventDefault();
        const rowEl = grip.closest('[data-spot-id]');
        if (!rowEl || rowEl.getAttribute('data-spot-section') !== 'included') return;
        try {
          beginArm(e, rowEl);
        } catch (err) {
          console.warn('站點排序蓄力失敗，已強制解鎖', err);
          hardUnlock();
        }
      };

      const onPointerMove = (e) => {
        if (outsideTap && e.pointerId === outsideTap.pointerId) {
          if (Math.hypot(e.clientX - outsideTap.x, e.clientY - outsideTap.y) > 10) {
            outsideTap = null;
          }
        }
        if (arm && e.pointerId === arm.pointerId) {
          if (Math.hypot(e.clientX - arm.startX, e.clientY - arm.startY) > ARM_CANCEL_PX) cancelArm();
          else arm.lastY = e.clientY;
          return;
        }
        const s = session;
        if (!s || phase !== 'dragging' || e.pointerId !== s.pointerId) return;
        const y = e.clientY;
        const step = y - s.fingerY;
        s.fingerY = y;
        velTracker.push(y, performance.now());
        if (floatBody && !prefersReducedMotion()) {
          const tilt = clamp(velTracker.getVelocity(performance.now()) * 1.4, -TILT_MAX_DEG, TILT_MAX_DEG);
          floatBody.style.rotate = `${tilt.toFixed(2)}deg`;
          if (tiltTimer) clearTimeout(tiltTimer);
          tiltTimer = setTimeout(() => {
            tiltTimer = null;
            if (floatBody) floatBody.style.rotate = '0deg';
          }, 90);
        }
        if (s.residual !== 0 && step !== 0) {
          const take = Math.min(Math.abs(s.residual), Math.abs(step) * 0.6);
          s.residual -= Math.sign(s.residual) * take;
          if (Math.abs(s.residual) < 0.1) s.residual = 0;
        }
        if (!s.swapUnlocked && Math.abs(y - s.downY) >= SWAP_UNLOCK_PX) s.swapUnlocked = true;
        updateFloat(s);
        syncSwap(s, true);
        ensureEdge(s);
      };

      const onPointerUp = (e) => {
        if (arm && e.pointerId === arm.pointerId) {
          cancelArm();
          return;
        }
        const s = session;
        if (!s || phase !== 'dragging' || e.pointerId !== s.pointerId) return;
        try { listEl.releasePointerCapture(s.pointerId); } catch (_) {}
        stopEdge();
        if (tiltTimer) { clearTimeout(tiltTimer); tiltTimer = null; }
        if (floatBody) floatBody.style.rotate = '0deg';
        phase = 'settling';
        if (isIOSDevice) triggerHaptic('damped');

        const vy = velTracker.getVelocity(performance.now()) * 1000;
        const target = slotCenterOf(s, s.curIdx);
        let landed = false;
        const land = () => {
          if (landed || session !== s) return;
          landed = true;
          onLand(s);
        };
        settleSpring.start({
          from: s.floatCenter,
          to: target,
          velocity: vy,
          onHighFreq: (v) => {
            if (session !== s) return;
            setFloatCenter(s, v);
            if (!landed && Math.abs(v - target) < LAND_SNAP_PX) land();
          },
          onSettle: land
        });
        landFallbackTimer = setTimeout(() => {
          landFallbackTimer = null;
          land();
        }, 420);
      };

      // 托盤外暗幕單擊退出（捕獲階段攔截，避免點到模糊標題列或候選卡片誤觸發其他事件）
      const armOutsideClickSuppress = () => {
        suppressOutsideClick = true;
        if (suppressOutsideClickTimer) clearTimeout(suppressOutsideClickTimer);
        suppressOutsideClickTimer = setTimeout(() => {
          suppressOutsideClickTimer = null;
          suppressOutsideClick = false;
        }, 360);
      };
      document.addEventListener('pointerdown', (e) => {
        if (phase !== 'workbench' && phase !== 'settling') return;
        const t = e.target;
        const inIncluded = t && typeof t.closest === 'function' && Boolean(t.closest('#spotList > [data-spot-section="included"]'));
        const inTrayHeader = t && typeof t.closest === 'function' && Boolean(t.closest('#sortTrayBackdrop .rb-sort-tray-header'));
        if (inIncluded || inTrayHeader) {
          outsideTap = null;
          return;
        }
        outsideTap = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
        e.stopPropagation();
      }, true);

      document.addEventListener('pointerup', (e) => {
        if (!outsideTap || e.pointerId !== outsideTap.pointerId) return;
        const tap = outsideTap;
        outsideTap = null;
        if (phase !== 'workbench' && phase !== 'settling') return;
        if (Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) {
          e.stopPropagation();
          armOutsideClickSuppress();
          triggerHaptic('snap', { syncGesture: true });
          exitWorkbench({ discard: false });
        }
      }, true);

      document.addEventListener('click', (e) => {
        if (suppressOutsideClick) {
          suppressOutsideClick = false;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        // 在連續排序工作台停留期，點擊已納入條狀卡片絕不觸發進入詳情頁
        if (phase === 'workbench' || phase === 'settling') {
          const t = e.target;
          if (t && typeof t.closest === 'function' && t.closest('#spotList > [data-spot-section="included"]')) {
            e.preventDefault();
            e.stopPropagation();
          }
        }
      }, true);

      // 對外掛載退出控制供 Esc 與切房呼叫
      window.exitSortWorkbench = (opts) => {
        if (phase === 'idle' && !listEl.classList.contains('rb-sort-mode')) return false;
        exitWorkbench(opts || { discard: false });
        return true;
      };
      window.isSortWorkbenchActive = () => (phase !== 'idle' || listEl.classList.contains('rb-sort-mode'));

      listEl.addEventListener('pointerdown', onPointerDown);
      listEl.addEventListener('contextmenu', (e) => {
        if (phase !== 'idle') e.preventDefault();
      });
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      window.addEventListener('pointerup', onPointerUp, { passive: true });
      window.addEventListener('pointercancel', (e) => {
        if (outsideTap && e.pointerId === outsideTap.pointerId) outsideTap = null;
        if (arm && e.pointerId === arm.pointerId) {
          cancelArm();
          return;
        }
        if (session && e.pointerId === session.pointerId) interruptSession();
      }, { passive: true });
      window.addEventListener('blur', interruptSession);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) interruptSession();
      });
    }

    // 統一頂部「防切邊置中 ＋ 互斥展開 ＋ 四重空間收合引導」氣泡設定（一律不自動倒數消失）
    const CUSTOM_DROPDOWNS = {
      syncStatus: { btn: 'syncStatusPillBtn', menu: 'syncStatusPopover' },
      datePicker: { btn: 'datePickerDropdownBtn', menu: 'datePickerDropdownMenu' },
      dateHoursStatus: { btn: 'dateHoursStatusBtn', menu: 'dateHoursStatusMenu' },
      roleSwitcher: { btn: 'roleSwitcherPillBtn', menu: 'roleSwitcherPopover' }
    };

    let calendarViewYear = new Date().getFullYear();
    let calendarViewMonth = new Date().getMonth();

    function syncCalendarViewToDate(dateStr) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return;
      const [y, m] = dateStr.split('-').map(Number);
      calendarViewYear = y;
      calendarViewMonth = m - 1;
    }

    function getClosedWeekdaysSet() {
      const closedDays = new Set();
      const checkedSpots = (state.spots || []).filter(s => s && s.checked);
      checkedSpots.forEach((spot) => {
        if (!spot.weeklyHours) return;
        for (let d = 0; d < 7; d++) {
          const val = readWeeklyDayValue(spot.weeklyHours, d);
          if (val && /^(公休|休息|店休|休館|未營業)$|當日公休/.test(val)) {
            closedDays.add(d);
          }
        }
      });
      return closedDays;
    }

    function renderCalendarPopover(slideDirection) {
      const monthLabel = document.getElementById('calendarMonthLabel');
      const grid = document.getElementById('calendarDaysGrid');
      if (!grid) return;

      if (monthLabel) {
        const nextLabel = `${calendarViewYear} 年 ${calendarViewMonth + 1} 月`;
        const changed = monthLabel.textContent !== nextLabel;
        monthLabel.textContent = nextLabel;
        if (changed && slideDirection) {
          playDirectionalOrderAnim(monthLabel, slideDirection);
        }
      }

      const todayStr = getLocalDateString();
      const selectedStr = state.plannedDate || todayStr;
      const closedWeekdays = getClosedWeekdaysSet();

      const firstDayOfMonth = new Date(calendarViewYear, calendarViewMonth, 1);
      const startWeekday = firstDayOfMonth.getDay();
      const daysInMonth = new Date(calendarViewYear, calendarViewMonth + 1, 0).getDate();
      const prevMonthDays = new Date(calendarViewYear, calendarViewMonth, 0).getDate();

      const cells = [];
      for (let i = startWeekday - 1; i >= 0; i--) {
        const d = new Date(calendarViewYear, calendarViewMonth - 1, prevMonthDays - i);
        cells.push({ dateObj: d, inMonth: false });
      }
      for (let day = 1; day <= daysInMonth; day++) {
        const d = new Date(calendarViewYear, calendarViewMonth, day);
        cells.push({ dateObj: d, inMonth: true });
      }
      const trailing = (7 - (cells.length % 7)) % 7;
      for (let day = 1; day <= trailing; day++) {
        const d = new Date(calendarViewYear, calendarViewMonth + 1, day);
        cells.push({ dateObj: d, inMonth: false });
      }

      grid.innerHTML = cells.map(({ dateObj, inMonth }) => {
        const dateStr = getLocalDateString(dateObj);
        const dayNum = dateObj.getDate();
        const dow = dateObj.getDay();
        const isSelected = dateStr === selectedStr;
        const isToday = dateStr === todayStr;
        const isWeekend = dow === 0 || dow === 6;
        const hasClosedSpot = closedWeekdays.has(dow);

        let cls = 'rb-btn relative h-7 rounded-[6px] text-[11px] font-bold flex flex-col items-center justify-center cursor-pointer tabular-nums ';
        if (isSelected) {
          cls += 'rb-btn-ink text-white';
        } else if (!inMonth) {
          cls += 'text-[var(--ink-muted)]/55 hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]';
        } else if (isToday) {
          cls += 'bg-[var(--accent-soft-bg)] text-[var(--accent-primary)] border border-[var(--accent-soft-border)]';
        } else if (isWeekend) {
          cls += 'text-[var(--accent-primary)] hover:bg-[var(--bg-hover)]';
        } else {
          cls += 'text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]';
        }

        const dots = [];
        if (isToday) dots.push(`<span class="w-1 h-1 rounded-full ${isSelected ? 'bg-white' : 'bg-roseTea'}"></span>`);
        if (hasClosedSpot && inMonth) dots.push(`<span class="w-1 h-1 rounded-full ${isSelected ? 'bg-amber-200' : 'bg-amber-500'}"></span>`);
        const dotRow = dots.length > 0
          ? `<span class="absolute bottom-1 flex items-center gap-0.5">${dots.join('')}</span>`
          : '';

        return `
          <button type="button" onclick="pickCalendarDate('${dateStr}')"
            aria-label="${dateStr}${isToday ? '（今天）' : ''}${hasClosedSpot ? '（當日有已勾選站點公休）' : ''}"
            class="${cls}">
            <span>${dayNum}</span>
            ${dotRow}
          </button>
        `;
      }).join('');
    }

    function toggleDatePickerPopover() {
      const menu = document.getElementById('datePickerDropdownMenu');
      const willOpen = menu ? !menu.classList.contains('is-open') : false;
      if (willOpen) {
        syncCalendarViewToDate(state.plannedDate || getLocalDateString());
        renderCalendarPopover(0);
      }
      toggleCustomDropdown('datePicker');
    }

    function shiftCalendarMonth(delta) {
      calendarViewMonth += delta;
      if (calendarViewMonth < 0) {
        calendarViewMonth = 11;
        calendarViewYear--;
      } else if (calendarViewMonth > 11) {
        calendarViewMonth = 0;
        calendarViewYear++;
      }
      renderCalendarPopover(delta > 0 ? 1 : -1);
    }

    function jumpCalendarToToday() {
      const todayStr = getLocalDateString();
      const prevKey = calendarViewYear * 12 + calendarViewMonth;
      syncCalendarViewToDate(todayStr);
      const nextKey = calendarViewYear * 12 + calendarViewMonth;
      renderCalendarPopover(nextKey === prevKey ? 0 : (nextKey > prevKey ? 1 : -1));
      pickCalendarDate(todayStr);
    }

    function pickCalendarDate(dateStr) {
      closeAllCustomDropdowns();
      setPlannedDate(dateStr);
    }

    function syncHeaderDropdownElevation() {
      const header = document.getElementById('appHeader');
      const backdrop = document.getElementById('headerPopoverBackdrop');
      const hasOpen = Object.values(CUSTOM_DROPDOWNS).some((ids) => {
        const m = document.getElementById(ids.menu);
        return m && m.classList.contains('is-open');
      });
      if (header) header.classList.toggle('has-open-dropdown', hasOpen);
      if (backdrop) backdrop.classList.toggle('is-visible', hasOpen);
    }

    function closeAllCustomDropdowns(exceptKey) {
      Object.entries(CUSTOM_DROPDOWNS).forEach(([key, ids]) => {
        if (key === exceptKey) return;
        const btn = document.getElementById(ids.btn);
        const menu = document.getElementById(ids.menu);
        if (btn) btn.setAttribute('aria-expanded', 'false');
        if (menu) {
          menu.classList.remove('is-open');
          menu.style.transform = '';
        }
      });
      if (!exceptKey || exceptKey !== 'roleSwitcher') {
        editingRoleId = null;
      }
      syncHeaderDropdownElevation();
    }

    function openCustomDropdown(key) {
      const cfg = CUSTOM_DROPDOWNS[key];
      if (!cfg) return;
      const btn = document.getElementById(cfg.btn);
      const menu = document.getElementById(cfg.menu);
      if (!btn || !menu) return;
      closeAllCustomDropdowns(key);
      const headerEl = document.getElementById('appHeader');
      const headerRect = headerEl ? headerEl.getBoundingClientRect() : null;
      menu.style.top = `${Math.round((headerRect && headerRect.bottom > 0 ? headerRect.bottom : 72) + 8)}px`;
      btn.setAttribute('aria-expanded', 'true');
      menu.style.transform = '';
      menu.classList.add('is-open');
      syncHeaderDropdownElevation();
    }

    function toggleCustomDropdown(key) {
      const cfg = CUSTOM_DROPDOWNS[key];
      if (!cfg) return;
      const btn = document.getElementById(cfg.btn);
      const menu = document.getElementById(cfg.menu);
      if (!btn || !menu) return;
      const willOpen = !menu.classList.contains('is-open');
      if (willOpen) {
        openCustomDropdown(key);
      } else {
        closeAllCustomDropdowns();
      }
    }

    // 彈窗系統：嚴格禁止切換 display: none（改以 visibility/opacity/pointer-events 常駐，徹底消除冷啟動首幀卡頓）
    function syncModalDepthState() {
      const anyOpen = Boolean(document.querySelector('.rb-modal-backdrop.is-open'));
      document.body.classList.toggle('is-modal-depth-active', anyOpen);
    }

    function openUnifiedModal(modal) {
      if (!modal) return;
      modal.setAttribute('aria-hidden', 'false');
      modal.classList.add('is-open');
      syncModalDepthState();
    }

    function closeUnifiedModal(modal) {
      if (!modal) return;
      if (document.activeElement && modal.contains(document.activeElement) && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      syncModalDepthState();
    }

    const segmentedLiquidTimers = new WeakMap();

    function syncSegmentedIndicator(containerId, indicatorId, activeBtn) {
      const container = document.getElementById(containerId);
      const indicator = document.getElementById(indicatorId);
      if (!container || !indicator || !activeBtn) return;
      requestAnimationFrame(() => {
        const w = activeBtn.offsetWidth;
        const left = activeBtn.offsetLeft;
        if (w > 0) {
          const prevLeft = indicator.dataset.lastLeft;
          const moved = prevLeft !== undefined && Math.abs(Number(prevLeft) - left) > 1;
          indicator.dataset.lastLeft = String(left);
          indicator.style.width = `${w}px`;
          indicator.style.transform = `translate3d(${left}px, 0, 0)`;
          indicator.style.opacity = '1';
          // Liquid Glass 動靜分離：僅滑塊移動約 260ms 期間啟用真正折射玻璃，靜止自動退回零 backdrop-filter 純 CSS 光學替代層
          if (moved) {
            const oldTimer = segmentedLiquidTimers.get(indicator);
            if (oldTimer) clearTimeout(oldTimer);
            indicator.classList.add('is-liquid-moving');
            playMicroMotion('lens', indicator);
            const t = setTimeout(() => {
              indicator.classList.remove('is-liquid-moving');
              segmentedLiquidTimers.delete(indicator);
            }, 260);
            segmentedLiquidTimers.set(indicator, t);
          }
        }
      });
    }

    function syncAllSegmentedIndicators() {
      const activeModeBtn = document.querySelector(`.mode-btn[data-mode="${state.travelMode}"]`);
      syncSegmentedIndicator('travelModeSegmented', 'travelModeIndicator', activeModeBtn);
      const activeMobileModeBtn = document.querySelector(`.mobile-mode-btn[data-mobile-mode="${state.travelMode}"]`);
      syncSegmentedIndicator('mobileTravelModeSegmented', 'mobileTravelModeIndicator', activeMobileModeBtn);
      const activeMobileBtn = activeMobileTab === 'map'
        ? document.getElementById('mobileTabMapBtn')
        : document.getElementById('mobileTabListBtn');
      syncSegmentedIndicator('mobileTabSegmented', 'mobileTabIndicator', activeMobileBtn);
      syncNavProviderUI();
    }

    // ==========================================
    // 黑曜石動態島狀態引擎（Obsidian Dynamic Island — VRR Spring stiffness:420, damping:28）
    // 1. 誕生（Seed -> Pill）：從頂部種子微過衝張開，文字與 SVG 延遲 50ms 淡入
    // 2. 就地更新（In-Place Morph）：已顯示時就地微脈衝（scaleX 1.04 -> 1）無縫換字換圖
    // 3. 空間歸源退場（Retract）：反向收縮吸回螢幕最頂緣
    // ==========================================
    let statusPillTimer = null;
    let islandOpenP = 0;
    let islandIsVisible = false;
    let activeStatusPillTag = '';

    function syncStatusPillProgressBar(active, durationMs) {
      const bar = document.getElementById('statusMicroPillProgress');
      if (!bar) return;
      if (typeof bar.getAnimations === 'function') {
        bar.getAnimations().forEach((a) => a.cancel());
      }
      if (!active || !(Number(durationMs) > 0)) {
        bar.style.opacity = '0';
        bar.style.transform = 'scaleX(0)';
        return;
      }
      bar.style.opacity = '1';
      if (prefersReducedMotion() || typeof bar.animate !== 'function') {
        bar.style.transform = 'scaleX(1)';
        return;
      }
      bar.style.transform = 'scaleX(1)';
      bar.animate(
        [
          { transform: 'scaleX(1)' },
          { transform: 'scaleX(0)' }
        ],
        { duration: Number(durationMs), easing: 'linear', fill: 'forwards' }
      );
    }

    function dismissStatusMicroPillByTag(tag) {
      if (!tag || activeStatusPillTag !== tag) return;
      dismissStatusMicroPill(false);
    }
    const islandSpring = createSpringDriver({
      stiffness: 420,
      damping: 28,
      mass: 1,
      settlePosEps: 0.002,
      settleVelEps: 0.005,
      motionToken: 'obsidian-island'
    });

    function applyIslandMorphFrame(rawP, isRetracting) {
      const el = document.getElementById('statusMicroPill');
      if (!el) return;
      const p = Math.max(0, Math.min(1.08, Number(rawP) || 0));
      islandOpenP = p;
      const isDI = document.documentElement.classList.contains('is-dynamic-island');
      if (isDI) {
        const sy = 0.48 + 0.52 * p;
        el.style.transform = `translate3d(-50%, 0, 0) scaleY(${sy.toFixed(4)})`;
        el.style.opacity = Math.max(0, Math.min(1, p * 1.35)).toFixed(3);
        return;
      }
      const startY = isRetracting ? -16 : -18;
      const startSx = isRetracting ? 0.32 : 0.28;
      const startSy = isRetracting ? 0.70 : 0.65;
      const ty = startY * (1 - Math.min(1, p));
      const sx = startSx + (1 - startSx) * p;
      const sy = startSy + (1 - startSy) * p;
      const op = Math.max(0, Math.min(1, p * 1.45));
      el.style.transform = `translate3d(-50%, ${ty.toFixed(2)}px, 0) scale3d(${sx.toFixed(4)}, ${sy.toFixed(4)}, 1)`;
      el.style.opacity = op.toFixed(3);
    }

    function buildIslandIconSvg(resolvedTone) {
      if (resolvedTone === 'loading') {
        return renderIcon('spinner', { className: 'w-4 h-4 text-[#E2E8F0]', strokeWidth: 2.0 });
      }
      if (resolvedTone === 'error') {
        return renderIcon('alert-triangle', { className: 'w-4 h-4 text-[#FB7185]', strokeWidth: 2.0 });
      }
      if (resolvedTone === 'warning') {
        return renderIcon('alert-triangle', { className: 'w-4 h-4 text-[#FBBF24]', strokeWidth: 2.0 });
      }
      if (resolvedTone === 'neutral') {
        return renderIcon('check-draw', { className: 'w-3.5 h-3.5 text-slate-300', strokeWidth: 2.0 });
      }
      // 成功態（Quiet Jewelry）：純線條翡翠綠勾勒 SVG（#34D399）＋ ::before 玻璃內發光，絕不使用實心綠圓貼紙
      return renderIcon('check-draw', { className: 'w-4 h-4 text-[#34D399]', strokeWidth: 2.2 });
    }

    function dismissStatusMicroPill(immediate) {
      const el = document.getElementById('statusMicroPill');
      if (statusPillTimer) {
        clearTimeout(statusPillTimer);
        statusPillTimer = null;
      }
      activeStatusPillActionHandler = null;
      activeStatusPillTag = '';
      syncStatusPillProgressBar(false, 0);
      if (!el) return;
      if (!islandIsVisible && !el.classList.contains('is-visible')) return;
      islandIsVisible = false;
      islandSpring.stop();

      if (immediate || prefersReducedMotion()) {
        el.classList.remove('is-visible');
        applyIslandMorphFrame(0, true);
        return;
      }
      islandSpring.start({
        from: Math.max(0.05, Math.min(1, islandOpenP)),
        to: 0,
        velocity: 0,
        stiffness: 420,
        damping: 34,
        onHighFreq: (val) => applyIslandMorphFrame(val, true),
        onSettle: () => {
          el.classList.remove('is-visible');
          applyIslandMorphFrame(0, true);
        }
      });
    }

    // 跨平台環境偵測：
    // 1. 僅 Chromium（非 iOS WebKit/Safari）標記 html.has-svg-backdrop 以在小水滴啟用 SVG 邊緣折射
    // 2. 偵測 iPhone 15 Pro Standalone PWA（navigator.standalone === true 且安全區頂距 >= 50px）標記 html.is-dynamic-island
    function detectPlatformCapabilities(forceTestOverride) {
      const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
      const isIOS = /iPhone|iPad|iPod/i.test(ua);
      const isChromiumBlink = (/Chrome|Chromium|Edg/i.test(ua)) && !isIOS;
      document.documentElement.classList.toggle('has-svg-backdrop', isChromiumBlink);

      let safeTopPx = 0;
      let probe = document.getElementById('iosSafeAreaTopProbe');
      if (!probe && document.body) {
        probe = document.createElement('div');
        probe.id = 'iosSafeAreaTopProbe';
        probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top,0px);pointer-events:none;visibility:hidden;z-index:-1;';
        document.body.appendChild(probe);
      }
      if (probe) {
        safeTopPx = Math.round(probe.getBoundingClientRect().height || 0);
      }
      const isStandalone = Boolean(window.navigator && window.navigator.standalone === true);
      const hasDynamicIsland = typeof forceTestOverride === 'boolean'
        ? forceTestOverride
        : (isStandalone && safeTopPx >= 50);
      document.documentElement.classList.toggle('is-dynamic-island', hasDynamicIsland);
      return { isChromiumBlink, isStandalone, safeTopPx, hasDynamicIsland };
    }

    function positionStatusMicroPill() {
      const el = document.getElementById('statusMicroPill');
      if (!el) return;
      // 黑曜石動態島全平台鎖定於螢幕最頂部安全區中央（top: calc(env(safe-area-inset-top, 0px) + 8px)）
      el.style.top = '';
    }

    let activeStatusPillActionHandler = null;

    function handleStatusPillAction() {
      const fn = activeStatusPillActionHandler;
      dismissStatusMicroPill();
      if (typeof fn === 'function') {
        try { fn(); } catch (_) {}
      }
    }

    function showStatusPill(message, durationMs, tone, options) {
      const el = document.getElementById('statusMicroPill');
      const textEl = document.getElementById('statusMicroPillText');
      const iconEl = document.getElementById('statusMicroPillIcon');
      const actionBtn = document.getElementById('statusMicroPillActionBtn');
      if (!el) return;

      const msg = String(message || '').trim();
      if (!msg) return;
      const opts = (typeof durationMs === 'object' && durationMs !== null)
        ? durationMs
        : (options || {});
      const effectiveDurationMs = typeof durationMs === 'number' ? durationMs : opts.duration;
      const effectiveTone = tone || opts.tone || '';
      const isIsland = document.documentElement.classList.contains('is-dynamic-island');
      const hasAction = Boolean(opts.actionLabel && typeof opts.onAction === 'function');
      const duration = typeof effectiveDurationMs === 'number' && effectiveDurationMs >= 800
        ? effectiveDurationMs
        : (hasAction ? 4500 : (isIsland ? 2000 : 1850));

      let resolvedTone = 'success';
      if (effectiveTone === 'ok' || effectiveTone === 'success') {
        resolvedTone = 'success';
      } else if (effectiveTone === 'loading' || effectiveTone === 'sync') {
        resolvedTone = 'loading';
      } else if (effectiveTone === 'error') {
        resolvedTone = 'error';
      } else if (effectiveTone === 'warn' || effectiveTone === 'warning') {
        resolvedTone = 'warning';
      } else if (effectiveTone === 'neutral') {
        resolvedTone = 'neutral';
      } else if (/讀取|同步中|載入|定位中|解析地點|解析中/.test(msg)) {
        resolvedTone = 'loading';
      } else if (/失敗|錯誤|無法連線|異常/.test(msg)) {
        resolvedTone = 'error';
      } else if (/注意|逾時|離線|尚未|公休|待補|無法|請先|剪貼簿|分店/.test(msg)) {
        resolvedTone = 'warning';
      } else if (/已收回|已取消|已移至候選|暫時移出|已刪除|已還原|已從本機/.test(msg)) {
        resolvedTone = 'neutral';
      }

      positionStatusMicroPill();
      el.setAttribute('data-tone', resolvedTone);
      if (iconEl) {
        iconEl.innerHTML = buildIslandIconSvg(resolvedTone);
      }
      if (textEl) textEl.textContent = msg;

      activeStatusPillTag = opts.tag ? String(opts.tag) : '';
      if (actionBtn) {
        if (hasAction) {
          activeStatusPillActionHandler = opts.onAction;
          actionBtn.textContent = String(opts.actionLabel);
          actionBtn.classList.remove('hidden');
          el.classList.add('has-action');
        } else {
          activeStatusPillActionHandler = null;
          actionBtn.classList.add('hidden');
          el.classList.remove('has-action');
        }
      }
      syncStatusPillProgressBar(Boolean(opts.showProgress), duration);

      const alreadyVisible = islandIsVisible && el.classList.contains('is-visible') && islandOpenP > 0.65;
      islandIsVisible = true;
      el.classList.add('is-visible');

      if (alreadyVisible) {
        // 就地更新（In-Place Morph）：不重播進出場，直接微幅脈衝 scaleX(1.04) -> 1
        if (!prefersReducedMotion() && typeof el.animate === 'function') {
          el.getAnimations().forEach((a) => a.cancel());
          el.animate(
            [
              { transform: 'translate3d(-50%, 0, 0) scale3d(1, 1, 1)' },
              { transform: 'translate3d(-50%, 0, 0) scale3d(1.04, 1.01, 1)', offset: 0.42 },
              { transform: 'translate3d(-50%, 0, 0) scale3d(1, 1, 1)' }
            ],
            { duration: 220, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'none' }
          );
        }
      } else if (prefersReducedMotion()) {
        islandSpring.stop();
        applyIslandMorphFrame(1, false);
      } else {
        // 誕生（Seed -> Pill）：VRR Spring stiffness:420, damping:28 微幅過衝張開
        islandSpring.start({
          from: 0,
          to: 1,
          velocity: 0.6,
          stiffness: 420,
          damping: 28,
          onHighFreq: (val) => applyIslandMorphFrame(val, false),
          onSettle: () => applyIslandMorphFrame(1, false)
        });
      }

      if (statusPillTimer) clearTimeout(statusPillTimer);
      statusPillTimer = setTimeout(() => {
        statusPillTimer = null;
        dismissStatusMicroPill(false);
      }, duration);
    }

    // 相容既有內部呼叫別名
    function showToast(message, durationMs, tone, options) {
      showStatusPill(message, durationMs, tone, options);
    }

    // ==========================================
    // 11.6 原生 PWA share_target 攔截 ＋ 120Hz 極速匯入琉璃卡（含重複防呆與 3 拍落地動畫）
    // ==========================================
    const QUICK_IMPORT_CATEGORIES = ['咖啡甜點', '美食餐廳', '逛街散步', '景點玩樂', '其他地點'];
    const quickImportSpring = createSpringDriver({
      stiffness: SNAPPY_SPRING.stiffness,
      damping: SNAPPY_SPRING.damping,
      mass: 1,
      settlePosEps: 0.002,
      settleVelEps: 0.002,
      motionToken: 'quick-import'
    });
    let quickImportState = {
      active: false,
      requestId: 0,
      resolving: false,
      candidate: null,
      selectedCategory: '景點玩樂',
      duplicateSpot: null
    };

    function normalizeDuplicateQuerySearch(searchStr) {
      const raw = String(searchStr || '').trim();
      if (!raw) return '';
      const body = raw.startsWith('?') ? raw.slice(1) : raw;
      return body.replace(/\?(?=(?:room|share_url|share_text|share_title|share|api_url|backend)=)/gi, '&');
    }

    function parseShareIntentFromSearch(searchStr) {
      const params = new URLSearchParams(normalizeDuplicateQuerySearch(searchStr));
      const shareUrl = preprocessLocationInput(params.get('share_url') || '');
      const shareText = preprocessLocationInput(params.get('share_text') || '');
      const shareTitle = preprocessLocationInput(params.get('share_title') || '');
      const shareShort = preprocessLocationInput(params.get('share') || '');
      if (!shareUrl && !shareText && !shareTitle && !shareShort) return null;

      const combined = [shareUrl, shareText, shareTitle, shareShort].filter(Boolean).join(' ');
      let extractedUrl = extractMapUrlFromText(combined);
      if (extractedUrl && !isSupportedMapUrl(extractedUrl)) {
        // 檢查組合字串中是否藏有支援的 Google / Apple 地圖連結
        const allUrls = combined.match(/https?:\/\/[^\s<>"'「」『』【】，。！？；：]+/gi) || [];
        const preferred = allUrls.find((u) => isSupportedMapUrl(u));
        if (preferred) extractedUrl = preferred.replace(/[.,;!?]+$/, '');
      }

      const stripUrl = (str) => String(str || '')
        .replace(/https?:\/\/[^\s<>"'「」『』【】，。！？；：]+/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const fallbackTitle = stripUrl(shareTitle) || stripUrl(shareText) || stripUrl(shareShort) || '';
      const rawQuery = extractedUrl || fallbackTitle || combined;
      if (!rawQuery) return null;

      return {
        rawQuery,
        extractedUrl,
        fallbackTitle,
        rawCombined: combined
      };
    }

    function captureInitialShareIntent() {
      const intent = parseShareIntentFromSearch(window.location.search);
      if (!intent) return null;

      // 立即清除網址列上的分享參數（同步修復雙 ? 並保留乾淨 ?room= 與 hash），防止重新整理重複觸發匯入
      try {
        const cleanParams = new URLSearchParams(normalizeDuplicateQuerySearch(window.location.search));
        ['share_url', 'share_text', 'share_title', 'share'].forEach((k) => cleanParams.delete(k));
        const qs = cleanParams.toString();
        const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`;
        window.history.replaceState({}, '', nextUrl);
      } catch (_) {}

      return intent;
    }

    function resolveActiveRoomFallbackForShare(provisionalRoomId) {
      if (!db && typeof firebase !== 'undefined' && firebaseConfig.databaseURL) {
        try {
          if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
          db = firebase.database();
        } catch (_) {}
      }
      if (!db) return Promise.resolve(null);
      return db.ref('appMeta/activeRoom').once('value')
        .then((snap) => {
          const meta = snap && typeof snap.val === 'function' ? snap.val() : null;
          const targetRoom = meta && meta.roomId ? extractRoomCodeFromInput(meta.roomId) : '';
          if (
            targetRoom
            && targetRoom !== provisionalRoomId
            && state.roomId === provisionalRoomId
            && state.spots.length === 0
          ) {
            if (meta.roomName) state.roomName = String(meta.roomName).trim();
            switchToRoom(targetRoom, { silent: true });
            if (meta.roomName && !state.roomName) state.roomName = String(meta.roomName).trim();
            refreshQuickImportDuplicateAndTitle();
            return targetRoom;
          }
          syncActiveRoomMeta(true);
          return state.roomId;
        })
        .catch(() => {
          syncActiveRoomMeta(true);
          return state.roomId;
        });
    }

    function mapInferredCategoryToQuickChip(nameText, categoryHint) {
      const res = inferSmartCategoryWithConfidence(nameText, categoryHint);
      if (res.confidence === 'low') return '其他地點';
      return normalizeSpotCategoryLabel(res.category);
    }

    // 智慧短名化（清單、橫向軌道與極速匯入卡共用：僅於前半段 >= 4 字且非純台灣縣市行政區名時截斷 | / ｜，詳情頁保留完整原名）
    function smartShortSpotName(rawName) {
      const full = String(rawName || '').trim();
      if (!full) return '未命名地點';
      const parts = full.split(/[|｜]/);
      if (parts.length > 1) {
        const head = parts[0].trim();
        const isPureTwArea = /^(?:台灣|臺灣)?(?:台北|臺北|新北|桃園|台中|臺中|台南|臺南|高雄|基隆|新竹|苗栗|彰化|南投|雲林|嘉義|屏東|宜蘭|花蓮|台東|臺東)[市縣]?(?:[\u4e00-\u9fff]{1,3}[區鄉鎮市])?$/.test(head);
        if (head.length >= 4 && !isPureTwArea) return head;
      }
      return full;
    }

    function normalizeSpotNameForDup(name) {
      return String(name || '')
        .toLowerCase()
        .replace(/[\s\-_·・|｜()（）【】\[\]「」『』.,!?'’"“”]+/g, '')
        .trim();
    }

    function computeCoordsDistanceMeters(pairA, pairB) {
      if (!pairA || !pairB) return Infinity;
      const toRad = (deg) => (deg * Math.PI) / 180;
      const dLat = toRad(pairB[0] - pairA[0]);
      const dLng = toRad(pairB[1] - pairA[1]);
      const a = Math.sin(dLat / 2) ** 2
        + Math.cos(toRad(pairA[0])) * Math.cos(toRad(pairB[0])) * Math.sin(dLng / 2) ** 2;
      return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function findDuplicateSpotInCurrentRoom(candidate) {
      if (!candidate) return null;
      const spots = Array.isArray(state.spots) ? state.spots : [];
      const candPlaceId = String(candidate.placeId || '').trim();
      const candNormName = normalizeSpotNameForDup(candidate.name);
      const candShortNormName = normalizeSpotNameForDup(smartShortSpotName(candidate.name));
      const candPair = parseCoordPair(candidate.coords);

      for (const spot of spots) {
        if (!spot) continue;
        if (candPlaceId && spot.placeId && String(spot.placeId).trim() === candPlaceId) {
          return spot;
        }
        const spotNorm = normalizeSpotNameForDup(spot.name);
        const spotShortNorm = normalizeSpotNameForDup(smartShortSpotName(spot.name));
        if (candNormName && spotNorm && (candNormName === spotNorm || (candShortNormName && candShortNormName === spotShortNorm))) {
          return spot;
        }
        if (candPair) {
          const spotPair = parseCoordPair(spot.coords);
          if (spotPair && computeCoordsDistanceMeters(candPair, spotPair) <= 30) {
            return spot;
          }
        }
      }
      return null;
    }

    function updateQuickImportCategoryUI() {
      const strip = document.getElementById('qiCategoryStrip');
      if (!strip) return;
      strip.querySelectorAll('[data-qi-cat]').forEach((btn) => {
        const isSel = btn.getAttribute('data-qi-cat') === quickImportState.selectedCategory;
        btn.classList.toggle('is-selected', isSel);
        btn.setAttribute('aria-checked', isSel ? 'true' : 'false');
      });
    }

    function selectQuickImportCategory(cat) {
      if (!QUICK_IMPORT_CATEGORIES.includes(cat)) return;
      quickImportState.selectedCategory = cat;
      updateQuickImportCategoryUI();
    }

    function updateQuickImportConfirmButton() {
      const btn = document.getElementById('qiConfirmBtn');
      const dupBadge = document.getElementById('qiDuplicateBadge');
      if (!btn) return;
      if (quickImportState.resolving) {
        btn.disabled = true;
        btn.textContent = `解析中…`;
        if (dupBadge) dupBadge.classList.add('hidden');
        return;
      }
      btn.disabled = !quickImportState.candidate;
      if (quickImportState.duplicateSpot) {
        if (dupBadge) dupBadge.classList.remove('hidden');
        btn.textContent = '直接查看';
      } else {
        if (dupBadge) dupBadge.classList.add('hidden');
        btn.textContent = `加入《${getCurrentRoomName()}》`;
      }
    }

    function refreshQuickImportDuplicateAndTitle() {
      if (!quickImportState.active) return;
      if (quickImportState.candidate) {
        quickImportState.duplicateSpot = findDuplicateSpotInCurrentRoom(quickImportState.candidate);
      }
      updateQuickImportConfirmButton();
    }

    function animateQuickImportPanelEnter() {
      const panel = document.getElementById('shareQuickImportPanel');
      if (!panel) return;
      quickImportSpring.stop();
      if (prefersReducedMotion()) {
        panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
        panel.style.opacity = '1';
        return;
      }
      panel.style.transform = 'translate3d(0, 48px, 0) scale(0.95)';
      panel.style.opacity = '0';
      quickImportSpring.start({
        from: 0,
        to: 1,
        velocity: 1.8,
        onHighFreq(p) {
          const ty = (1 - p) * 48;
          const sc = 0.95 + 0.05 * p;
          const op = Math.max(0, Math.min(1, p * 1.45));
          panel.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
          panel.style.opacity = op.toFixed(3);
        },
        onSettle() {
          panel.style.transform = 'translate3d(0, 0, 0) scale(1)';
          panel.style.opacity = '1';
        }
      });
    }

    function closeShareQuickImport(options) {
      const opts = options || {};
      const modal = document.getElementById('shareQuickImportModal');
      const panel = document.getElementById('shareQuickImportPanel');
      quickImportState.active = false;
      quickImportState.requestId++;
      document.body.classList.remove('is-quick-import-open');
      if (!modal || !modal.classList.contains('is-open')) {
        if (typeof opts.onClosed === 'function') opts.onClosed();
        return;
      }

      const finishClose = () => {
        closeUnifiedModal(modal);
        if (panel) panel.classList.remove('is-content-revealed');
        if (typeof opts.onClosed === 'function') opts.onClosed();
      };

      if (opts.immediate || !panel || prefersReducedMotion()) {
        quickImportSpring.stop();
        if (panel) {
          panel.style.transform = 'translate3d(0, 24px, 0) scale(0.94)';
          panel.style.opacity = '0';
        }
        finishClose();
        return;
      }

      // 第 2 拍：同步解除底層退遠景深＋淡暗幕，琉璃卡以 Snappy Spring 微縮下沉淡出
      modal.classList.remove('is-open');
      modal.setAttribute('aria-hidden', 'true');
      syncModalDepthState();

      quickImportSpring.stop();
      quickImportSpring.start({
        from: 0,
        to: 1,
        velocity: 1.2,
        onHighFreq(p) {
          const ty = 24 * p;
          const sc = 1 - 0.06 * p;
          const op = Math.max(0, 1 - p * 1.18);
          panel.style.transform = `translate3d(0, ${ty.toFixed(2)}px, 0) scale(${sc.toFixed(4)})`;
          panel.style.opacity = op.toFixed(3);
        },
        onSettle() {
          panel.style.transform = 'translate3d(0, 24px, 0) scale(0.94)';
          panel.style.opacity = '0';
          panel.classList.remove('is-content-revealed');
          if (typeof opts.onClosed === 'function') opts.onClosed();
        }
      });
    }

    function renderQuickImportResolvedView(candidate, errorMsg) {
      const panel = document.getElementById('shareQuickImportPanel');
      const skel = document.getElementById('qiSkeletonView');
      const content = document.getElementById('qiContentView');
      const titleEl = document.getElementById('qiSpotTitle');
      const ratingRow = document.getElementById('qiRatingRow');
      const hoursRow = document.querySelector('#qiContentView .rb-qi-hours-row');
      const hoursDot = document.getElementById('qiHoursDot');
      const hoursText = document.getElementById('qiHoursText');
      const errEl = document.getElementById('qiErrorNotice');
      if (!panel || !content) return;

      if (titleEl) {
        titleEl.textContent = smartShortSpotName(candidate.name) || candidate.name || '未命名地點';
      }

      if (ratingRow) {
        const parts = [];
        if (candidate.rating) {
          const revPart = candidate.reviewCount
            ? ` <span class="text-[var(--ink-l4)] font-medium">(${escapeHtml(candidate.reviewCount)})</span>`
            : '';
          parts.push(`<span class="rb-qi-star-pill"><span class="rb-qi-star-icon" aria-hidden="true">${renderIcon('star-filled', 'w-3 h-3')}</span><span>${escapeHtml(candidate.rating)}</span>${revPart}</span>`);
        }
        const district = extractTaiwanDistrict(candidate.address || '');
        if (district) {
          parts.push(`<span class="rb-qi-district-text">${escapeHtml(district)}</span>`);
        } else if (candidate.address) {
          parts.push(`<span class="rb-qi-district-text">${escapeHtml(candidate.address)}</span>`);
        }
        ratingRow.innerHTML = parts.length > 0
          ? parts.join('<span class="opacity-35" aria-hidden="true">·</span>')
          : '<span class="text-[var(--ink-l4)]">來自外部地圖分享</span>';
      }

      // 當日營業避雷燈號（綠＝營業中或當日有開／紅＝公休／灰＝未提供）
      const dateInfo = getPlannedDateInfo(state.plannedDate);
      const dayHours = getSpotHoursForPlannedDate(candidate);
      if (hoursRow && hoursDot && hoursText) {
        hoursRow.classList.remove('is-closed');
        hoursDot.className = 'rb-hours-dot';
        if (dayHours && dayHours.text) {
          if (dayHours.isClosed) {
            hoursDot.classList.add('is-closed');
            hoursRow.classList.add('is-closed');
            hoursText.textContent = `${dateInfo.shortDay}公休`;
          } else {
            hoursDot.classList.add('is-open');
            hoursText.textContent = `${dateInfo.shortDay} ${dayHours.text}`;
          }
        } else {
          hoursDot.classList.add('is-unknown');
          hoursText.textContent = '未提供營業時間';
        }
      }

      if (errEl) {
        if (errorMsg) {
          errEl.textContent = errorMsg;
          errEl.classList.remove('hidden');
        } else {
          errEl.textContent = '';
          errEl.classList.add('hidden');
        }
      }

      updateQuickImportCategoryUI();
      updateQuickImportConfirmButton();

      if (skel) skel.classList.add('hidden');
      content.classList.remove('hidden');
      panel.classList.remove('is-content-revealed');
      void content.offsetHeight;
      requestAnimationFrame(() => {
        panel.classList.add('is-content-revealed');
      });
    }

    function startShareQuickImport(intent, prelaunchedPromise) {
      if (!intent || !intent.rawQuery) return;
      const modal = document.getElementById('shareQuickImportModal');
      const panel = document.getElementById('shareQuickImportPanel');
      const skel = document.getElementById('qiSkeletonView');
      const content = document.getElementById('qiContentView');
      if (!modal || !panel) return;

      closeAllCustomDropdowns();
      const reqId = ++quickImportState.requestId;
      quickImportState.active = true;
      quickImportState.resolving = true;
      quickImportState.candidate = null;
      quickImportState.duplicateSpot = null;
      quickImportState.selectedCategory = '景點玩樂';

      if (skel) skel.classList.remove('hidden');
      if (content) content.classList.add('hidden');
      panel.classList.remove('is-content-revealed');
      updateQuickImportConfirmButton();

      document.body.classList.add('is-quick-import-open');
      openUnifiedModal(modal);
      animateQuickImportPanelEnter();

      const workerPromise = prelaunchedPromise || resolveViaWorker(intent.rawQuery, { nocache: false });
      Promise.resolve(workerPromise).then((data) => {
        if (!quickImportState.active || reqId !== quickImportState.requestId) return;

        // 若 Worker 辨識為多點路線（ROUTE），無縫轉交既有共編多站路線匯入彈窗
        if (data && !data.networkOrServerError && data.status === 'ROUTE') {
          let parsedStops = [];
          let parsedTravelMode = data.travelMode || '';
          const routeProvider = data.provider === 'apple' ? 'apple' : 'google';
          if (data.provider === 'apple' && Array.isArray(data.routeStops) && data.routeStops.length > 0) {
            parsedStops = buildPendingStopsFromAppleRoute(data.routeStops);
          } else {
            const routeUrl = data.finalUrl || intent.extractedUrl || intent.rawQuery;
            const parsedRoute = extractMultiStopRouteFromUrl(routeUrl);
            if (parsedRoute && parsedRoute.stops && parsedRoute.stops.length > 0) {
              parsedStops = parsedRoute.stops;
              parsedTravelMode = parsedRoute.travelMode || parsedTravelMode;
            }
          }
          if (parsedStops.length > 0) {
            closeShareQuickImport({ immediate: true });
            openSpotModal();
            const smartInp = document.getElementById('inputSmartLocation');
            if (smartInp) smartInp.value = intent.extractedUrl || intent.rawQuery;
            applyMultiStopRouteToModal(parsedStops, parsedTravelMode, { provider: routeProvider });
            return;
          }
        }

        // 若為 AMBIGUOUS，取第一筆最相符候選；若解析失敗仍保留分享文字／連結供快速加入
        let resolvedObj = null;
        let fallbackErrorMsg = '';
        if (data && !data.networkOrServerError && data.status === 'RESOLVED') {
          resolvedObj = data;
        } else if (data && !data.networkOrServerError && data.status === 'AMBIGUOUS' && Array.isArray(data.candidates) && data.candidates.length > 0) {
          resolvedObj = data.candidates[0];
        } else {
          fallbackErrorMsg = '雲端細節解析略過，可直接快速加入或稍後補抓店家資訊';
        }

        const rawName = (resolvedObj && (resolvedObj.title || resolvedObj.name)) || intent.fallbackTitle || intent.rawQuery;
        const cleanName = String(rawName || '').trim().slice(0, 80) || '新分享地點';
        const address = (resolvedObj && resolvedObj.address) || '';
        const coords = (resolvedObj && resolvedObj.coords) || '';
        const coordSource = (resolvedObj && resolvedObj.coordSource) || (coords ? 'google_places_api' : '');
        const placeId = (resolvedObj && resolvedObj.placeId) || '';
        const finalUrl = (resolvedObj && resolvedObj.finalUrl)
          || intent.extractedUrl
          || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(cleanName)}`;
        const sourceProvider = isAppleMapsUrl(finalUrl || intent.extractedUrl) ? 'apple' : 'google';
        const weeklyHours = (resolvedObj && resolvedObj.weeklyHours && typeof resolvedObj.weeklyHours === 'object')
          ? resolvedObj.weeklyHours
          : null;
        const openingHours = (resolvedObj && (resolvedObj.generalHours || resolvedObj.openingHours)) || '';
        const categoryHint = (resolvedObj && resolvedObj.categoryHint) || '';

        const candidate = {
          name: cleanName,
          address,
          phone: (resolvedObj && resolvedObj.phone) || '',
          rating: (resolvedObj && resolvedObj.rating) || '',
          reviewCount: (resolvedObj && resolvedObj.reviewCount) || '',
          priceLevel: (resolvedObj && resolvedObj.priceLevel) || '',
          openingHours,
          weeklyHours,
          url: finalUrl,
          placeId,
          coords,
          coordSource,
          sourceProvider,
          metaFetchedAt: resolvedObj ? Date.now() : 0
        };

        quickImportState.resolving = false;
        quickImportState.candidate = candidate;
        quickImportState.selectedCategory = mapInferredCategoryToQuickChip(cleanName, categoryHint);
        quickImportState.duplicateSpot = findDuplicateSpotInCurrentRoom(candidate);

        renderQuickImportResolvedView(candidate, fallbackErrorMsg);
      }).catch(() => {
        if (!quickImportState.active || reqId !== quickImportState.requestId) return;
        const fallbackName = intent.fallbackTitle || intent.rawQuery || '新分享地點';
        const candidate = {
          name: fallbackName,
          address: '',
          phone: '',
          rating: '',
          reviewCount: '',
          priceLevel: '',
          openingHours: '',
          weeklyHours: null,
          url: intent.extractedUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(fallbackName)}`,
          placeId: '',
          coords: '',
          coordSource: '',
          sourceProvider: isAppleMapsUrl(intent.extractedUrl) ? 'apple' : 'google',
          metaFetchedAt: 0
        };
        quickImportState.resolving = false;
        quickImportState.candidate = candidate;
        quickImportState.selectedCategory = mapInferredCategoryToQuickChip(fallbackName, '');
        quickImportState.duplicateSpot = findDuplicateSpotInCurrentRoom(candidate);
        renderQuickImportResolvedView(candidate, '目前無法連線雲端解析，仍可直接加入行程');
      });
    }

    function confirmShareQuickImport() {
      if (!quickImportState.active || quickImportState.resolving || !quickImportState.candidate) return;

      // 重複站點防呆：「直接查看」收起卡片、平滑移向該標點並開啟詳情頁
      if (quickImportState.duplicateSpot) {
        const targetId = quickImportState.duplicateSpot.id;
        closeShareQuickImport();
        setTimeout(() => {
          if (targetId && state.spots.some((s) => s && s.id === targetId)) {
            openSpotDetailFromList(targetId);
          }
        }, 80);
        return;
      }

      // 第 1 拍（0ms 樂觀寫入 + 觸覺震動）
      const confirmBtn = document.getElementById('qiConfirmBtn');
      if (confirmBtn && typeof confirmBtn.animate === 'function' && !prefersReducedMotion()) {
        confirmBtn.animate(
          [{ transform: 'scale(1)' }, { transform: 'scale(0.96)', offset: 0.45 }, { transform: 'scale(1)' }],
          { duration: 150, easing: 'ease-out' }
        );
      }
      triggerHaptic('confirm');

      const cand = quickImportState.candidate;
      const myRoleId = getActiveRoleId();
      const myRoleName = getActiveRoleName();
      const nowTs = Date.now();
      const newSpot = {
        id: `spot-${nowTs}-${Math.random().toString(36).slice(2, 5)}`,
        name: cand.name,
        address: cand.address || '',
        phone: cand.phone || '',
        rating: cand.rating || '',
        reviewCount: cand.reviewCount || '',
        priceLevel: cand.priceLevel || '',
        category: quickImportState.selectedCategory || '景點玩樂',
        openingHours: cand.openingHours || '',
        note: '一起去探索這個地方吧！',
        url: cand.url || '',
        placeId: cand.placeId || '',
        metaFetchedAt: cand.metaFetchedAt || 0,
        coords: cand.coords || '',
        coordSource: cand.coordSource || '',
        sourceProvider: cand.sourceProvider || 'google',
        checked: true,
        votes: 1,
        voters: { [myRoleId]: myRoleName },
        lastVotedAt: nowTs,
        createdAt: nowTs,
        comments: []
      };
      if (cand.weeklyHours) newSpot.weeklyHours = cand.weeklyHours;

      state.spots.push(newSpot);
      state.selectedId = newSpot.id;
      if (lastOrderBeforeOptimize) clearUndoOptimizeState(true);
      const spotOrdinal = state.spots.length;
      const shortName = smartShortSpotName(newSpot.name) || newSpot.name;
      saveState();

      // 先於原地完成清單與標點渲染（暫緩運鏡，等待第 2 拍浮島退場後由第 3 拍聚焦）
      deferMapPanForModalClose = true;
      renderAll();
      deferMapPanForModalClose = false;

      // 第 2 拍（0–250ms 浮島下沉歸位、底層抽屜回彈 scale(1)）
      closeShareQuickImport();

      // 第 3 拍（200–600ms 空間焦點 panTo ＋ 新標點 Q 彈 scale(0.2→1.15→1) ＋ 頂部膠囊「返回地圖」）
      setTimeout(() => {
        if (isMobileSheetViewport() && getMobileSheetDetent() === 'full') {
          setMobileSheetDetent('half', { pane: 'list', recenterMap: false });
        }
        const liveSpot = state.spots.find((s) => s && s.id === newSpot.id);
        if (liveSpot) {
          focusSpotPairOnActiveMap(liveSpot, isMobileSheetViewport() ? 'half' : undefined);
          requestAnimationFrame(() => {
            animateNewMapPinsEntrance([liveSpot.id], { quickImport: true });
          });
        }
        // 極速匯入卡已搭配地圖運鏡與標點 Q 彈進場，不再疊跳動態島搶焦
      }, 200);
    }

    function escapeHtml(str) {
      return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function copyTextToClipboard(text) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).catch(() => {});
        return true;
      }
      try {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.top = '-9999px';
        textarea.style.left = '-9999px';
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(textarea);
        return ok;
      } catch (e) {
        return false;
      }
    }

    function triggerShake(el) {
      if (!el) return;
      el.classList.remove('dp-shake');
      void el.offsetWidth;
      el.classList.add('dp-shake');
      const cleanup = () => el.classList.remove('dp-shake');
      el.addEventListener('animationend', cleanup, { once: true });
      setTimeout(cleanup, 480);
    }

    function setButtonLoading(btn, isLoading, loadingText) {
      if (!btn) return;
      if (isLoading) {
        if (!btn.dataset.dpOrigHtml) btn.dataset.dpOrigHtml = btn.innerHTML;
        btn.disabled = true;
        btn.classList.add('opacity-80', 'cursor-wait');
        const label = escapeHtml(loadingText || '處理中...');
        btn.innerHTML = `<span class="inline-flex items-center justify-center gap-1.5"><svg class="w-3.5 h-3.5 animate-spin shrink-0" viewBox="0 0 24 24" fill="none"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="3"></circle><path class="opacity-85" fill="currentColor" d="M4 12a8 8 0 018-8v3a5 5 0 00-5 5H4z"></path></svg><span>${label}</span></span>`;
      } else {
        if (btn.dataset.dpOrigHtml !== undefined) {
          btn.innerHTML = btn.dataset.dpOrigHtml;
          delete btn.dataset.dpOrigHtml;
        }
        btn.disabled = false;
        btn.classList.remove('opacity-80', 'cursor-wait');
      }
    }

    // 首屏載入後 120ms / requestIdleCallback 預熱 GPU 合成層與詳情軌道幾何，消除首次切頁與首次彈窗掉幀
    function scheduleGpuLayerPrewarm() {
      const doPrewarm = () => {
        if (detailCarousel) detailCarousel.refreshMetrics();
        if (sheetController) sheetController.refreshMetrics();
        const prewarmEls = [
          document.getElementById('mobilePaneDetail'),
          document.getElementById('spotModal'),
          document.getElementById('shareQuickImportModal'),
          document.getElementById('statusMicroPill')
        ].filter(Boolean);
        prewarmEls.forEach((el) => {
          void el.offsetHeight;
        });
      };
      setTimeout(() => {
        if (typeof window.requestIdleCallback === 'function') {
          window.requestIdleCallback(doPrewarm, { timeout: 300 });
        } else {
          requestAnimationFrame(doPrewarm);
        }
      }, 120);
    }

    function initModularControllers() {
      // 1. 純 GPU 虛擬環形軌道（翻牌直切 ＋ 長滑懸停）
      detailCarousel = createVirtualRingCarousel({
        wrapId: 'detailSpotRailWrap',
        stageId: 'detailSpotRail',
        onSelectSpot(spotId, slideDirection) {
          if (!spotId || !state.spots.some(s => s.id === spotId)) return;
          if (state.selectedId !== spotId) {
            state.selectedId = spotId;
            previewWeeklyDrawerOpen = false;
            renderSpotList();
            renderPreview({
              skipCarouselSync: true,
              animateContent: true,
              slideDirection: slideDirection || 1
            });
          }
          const curSpot = state.spots.find(s => s.id === spotId);
          if (curSpot) scheduleMapFocus(curSpot, false);
        },
        onCruiseChange(cruising) {
          const animBody = document.getElementById('previewDetailAnimBody');
          if (animBody) animBody.classList.toggle('is-cruising', Boolean(cruising));
        },
        onDragProgress(dxPx, progress01, isDragging) {
          applyDetailDragDepth(dxPx, progress01, isDragging);
        },
        onTapActive(spotId) {
          const curSpot = state.spots.find(s => s.id === spotId);
          if (curSpot) scheduleMapFocus(curSpot, true);
        }
      });

      // 2. 底部三段式空間抽屜（120Hz 背景景深同步 ＋ 右抽屜橫滑前預同步 ＋ Full 態 0Hz WebGL 凍結）
      sheetController = createBottomSheetController({
        getSelectedSpotId: () => state.selectedId,
        onBeforeSwipeToDetail() {
          if (state.spots.length > 0) {
            renderPreview({ skipCarouselSync: true, animateContent: false });
            if (detailCarousel) {
              detailCarousel.refreshMetrics();
              detailCarousel.sync(getOrderedSpots(), state.selectedId, false);
            }
          }
        },
        onMapFreezeChange(frozen) {
          if (frozen) cancelActiveMapCamera();
        },
        onPaneChanged(pane) {
          closeSpotActionMenu();
          if (pane === 'detail' && detailCarousel) {
            detailCarousel.refreshMetrics();
            detailCarousel.sync(getOrderedSpots(), state.selectedId, false);
          }
        },
        onRecenterMap(targetDetent) {
          const spot = state.spots.find(s => s.id === state.selectedId);
          if (spot) focusSpotPairOnActiveMap(spot, targetDetent === 'peek' ? 'peek' : 'half');
        }
      });
      sheetController.init();
      detectPlatformCapabilities();

      // 背景分頁 0Hz 休眠護欄 ＋ 切回前景背景收店喚醒回饋（狀態膠囊提示 ＋ 自動 fitBounds ＋ 新標點 Q 彈進場）
      onVisibilityChange((hidden) => {
        if (hidden) {
          cancelActiveMapCamera();
          hiddenBaselineSpotIds = new Set((state.spots || []).map((s) => s && s.id).filter(Boolean));
          if (state.roomId) hydratedRoomId = state.roomId;
          backgroundAddedSpotIds.clear();
          foregroundResumeWatch = null;
          return;
        }
        // 切回前景：若背景期間有暫存快照則先套用
        if (pendingRemoteSync !== null && !isMotionBusy()) {
          const queued = pendingRemoteSync;
          pendingRemoteSync = null;
          applyRemoteRoomSnapshot(queued);
        }
        if (backgroundAddedSpotIds.size > 0) {
          scheduleBackgroundWakeupFeedback();
        } else if (hiddenBaselineSpotIds && state.roomId) {
          // 涵蓋 iOS PWA 背景暫停 WebSocket、切回前景瞬間才補推新站的場景（4.5s 喚醒視窗）
          foregroundResumeWatch = {
            roomId: state.roomId,
            baselineIds: new Set(hiddenBaselineSpotIds),
            expiresAt: Date.now() + 4500
          };
        }
      });

      // 3. 頂部微狀態膠囊支援上滑立即關閉
      const pill = document.getElementById('statusMicroPill');
      if (pill) {
        let pillTouchStartY = 0;
        pill.addEventListener('touchstart', (e) => {
          if (e.touches && e.touches.length === 1) pillTouchStartY = e.touches[0].clientY;
        }, { passive: true });
        pill.addEventListener('touchmove', (e) => {
          if (e.touches && e.touches.length === 1 && (e.touches[0].clientY - pillTouchStartY) < -12) {
            dismissStatusMicroPill();
          }
        }, { passive: true });
      }
    }

    function initUnifiedMotionEngine() {
      // 1. 桌機滑鼠微光追蹤（僅限 mouse 指標）
      let spotlightRaf = 0;
      document.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse') return;
        const card = e.target && typeof e.target.closest === 'function' ? e.target.closest('.rb-spotlight') : null;
        if (!card) return;
        const clientX = e.clientX;
        const clientY = e.clientY;
        if (spotlightRaf) cancelAnimationFrame(spotlightRaf);
        spotlightRaf = requestAnimationFrame(() => {
          const rect = card.getBoundingClientRect();
          card.style.setProperty('--spot-x', `${(clientX - rect.left).toFixed(1)}px`);
          card.style.setProperty('--spot-y', `${(clientY - rect.top).toFixed(1)}px`);
        });
      }, { passive: true });

      // 2. 指尖徑向光暈（Touch Glow：pointerdown 座標微弱光暈）＋ 光感按鈕微彈回饋
      const touchGlowTimers = new WeakMap();
      document.addEventListener('pointerdown', (e) => {
        if (prefersReducedMotion()) return;
        const el = e.target && typeof e.target.closest === 'function'
          ? e.target.closest('.rb-btn:not(:disabled), .rb-spot-card')
          : null;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        el.style.setProperty('--glow-x', `${(e.clientX - rect.left).toFixed(1)}px`);
        el.style.setProperty('--glow-y', `${(e.clientY - rect.top).toFixed(1)}px`);
        el.classList.add('is-touch-glow');
        const oldT = touchGlowTimers.get(el);
        if (oldT) clearTimeout(oldT);
        const t = setTimeout(() => {
          el.classList.remove('is-touch-glow');
          touchGlowTimers.delete(el);
        }, 260);
        touchGlowTimers.set(el, t);
      }, { passive: true });

      document.addEventListener('pointerup', (e) => {
        const btn = e.target && typeof e.target.closest === 'function'
          ? e.target.closest('#microCardMapLinksRow > a, #microCardDialBtn')
          : null;
        if (!btn || btn.disabled) return;
        playMicroMotion('optical-release', btn);
      }, { passive: true });

      // 3. 頂部氣泡四重收合引導之一：支援輕輕往上撥即彈性收回
      Object.values(CUSTOM_DROPDOWNS).forEach((cfg) => {
        const menuEl = document.getElementById(cfg.menu);
        if (!menuEl) return;
        let popStartY = 0;
        let popTracking = false;
        let popDy = 0;
        menuEl.addEventListener('touchstart', (e) => {
          if (!menuEl.classList.contains('is-open') || !e.touches || e.touches.length !== 1) return;
          if (e.target && typeof e.target.closest === 'function' && e.target.closest('input, textarea, select')) return;
          popStartY = e.touches[0].clientY;
          popDy = 0;
          popTracking = true;
        }, { passive: true });
        menuEl.addEventListener('touchmove', (e) => {
          if (!popTracking || !e.touches || e.touches.length !== 1) return;
          const dy = e.touches[0].clientY - popStartY;
          if (dy < 0) {
            // 若在內部可捲動清單且尚未捲到底，交給內部捲動不誤關
            const scroller = e.target && typeof e.target.closest === 'function' ? e.target.closest('.rb-cabinet-list, #dateHoursPopoverList') : null;
            if (scroller && scroller.scrollHeight > scroller.clientHeight + 2 && scroller.scrollTop + scroller.clientHeight < scroller.scrollHeight - 2) {
              popTracking = false;
              return;
            }
            popDy = dy;
            menuEl.style.transform = `translate3d(-50%, ${Math.max(-28, dy * 0.45).toFixed(1)}px, 0) scale(0.99)`;
          }
        }, { passive: true });
        const finishPopSwipe = () => {
          if (!popTracking) return;
          popTracking = false;
          menuEl.style.transform = '';
          if (popDy < -24) {
            closeAllCustomDropdowns();
          }
          popDy = 0;
        };
        menuEl.addEventListener('touchend', finishPopSwipe, { passive: true });
        menuEl.addEventListener('touchcancel', finishPopSwipe, { passive: true });
      });

      // 4. 初始化站點清單「一抓 ≡ 手風琴收摺靠向手指」排序引擎與雙模式 Liquid Glass 選擇器
      initAccordionDragReorder();
      initToggleTactilePress();
      initLgScrubPickers();
      const scrollBodyEl = document.getElementById('mobileSheetScrollBody');
      if (scrollBodyEl) {
        scrollBodyEl.addEventListener('scroll', () => closeSpotActionMenu(), { passive: true });
      }
      window.addEventListener('resize', () => closeSpotActionMenu(), { passive: true });

      // 5. 點擊外部（包含霧幕與地圖空白處）立即收合所有頂部氣泡（使用 composedPath 避免氣泡內原地重繪時誤關）
      document.addEventListener('click', (e) => {
        const target = e.target;
        const path = typeof e.composedPath === 'function' ? e.composedPath() : null;
        const insideAny = Object.values(CUSTOM_DROPDOWNS).some((ids) => {
          const btn = document.getElementById(ids.btn);
          const menu = document.getElementById(ids.menu);
          if (path) {
            return (btn && path.includes(btn)) || (menu && path.includes(menu));
          }
          return (btn && target && btn.contains(target)) || (menu && target && menu.contains(target));
        });
        if (!insideAny) closeAllCustomDropdowns();
      });

      // 4. Esc 快捷鍵關閉氣泡／彈窗／抽屜
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          if (typeof window.isSortWorkbenchActive === 'function' && window.isSortWorkbenchActive()) {
            window.exitSortWorkbench({ discard: false });
            return;
          }
          if (lgScrubState.open) {
            closeLgScrubPicker();
            return;
          }
          closeAllCustomDropdowns();
          closeSpotActionMenu();
          closeNavProviderPrompt();
          closeShareQuickImport();
          closeSpotModal();
          closeNicknameModal();
          const curDetent = getMobileSheetDetent();
          if (curDetent === 'full') setMobileSheetDetent('half');
          else if (curDetent === 'half') setMobileSheetDetent('peek');
        }
      });

      ['spotModal', 'shareQuickImportModal', 'navProviderPromptModal'].forEach((modalId) => {
        const el = document.getElementById(modalId);
        if (el) {
          el.addEventListener('click', (e) => {
            if (e.target === el) {
              if (modalId === 'spotModal') closeSpotModal();
              if (modalId === 'shareQuickImportModal') closeShareQuickImport();
              if (modalId === 'navProviderPromptModal') closeNavProviderPrompt();
            }
          });
        }
      });
    }

    // ==========================================
    // 12. 掛載內聯 HTML 事件介面至 window（原生 ES Module 必須顯式對外暴露）
    // ==========================================
    Object.assign(window, {
      addComment,
      applyResolvedOfficialTitle,
      cancelInlineRoleRename,
      checkBackendHealth,
      clearCandidatePicker,
      clearMultiStopMode,
      cloneTripAsNewRoom,
      closeAllCustomDropdowns,
      closeNicknameModal,
      chooseNavProviderFromPrompt,
      closeNavProviderPrompt,
      closeShareQuickImport,
      closeSpotActionMenu,
      closeSpotModal,
      confirmInlineRoleRename,
      confirmShareQuickImport,
      copyCurrentSpotAddress,
      copyCurrentSpotPhone,
      copyItineraryText,
      copyShareUrl,
      createNewRoom,
      deleteSpot,
      dismissStatusMicroPill,
      escapeHtml,
      fitAllMapMarkers,
      focusSelectedMapMarker,
      handleConnectorPillClick,
      handleDateHoursStatusClick,
      handleJoinRoomSubmit,
      handleMobileSheetDetentBtnClick,
      handleMobileSheetHeaderClick,
      handleMobileSheetScrimClick,
      handleMobileTabButtonClick,
      handleModalDeleteSpotClick,
      handleSaveSpot,
      handleSmartLocationInput,
      handleSmartLocationPaste,
      handleSpotActionMenuDelete,
      handleSpotActionMenuEdit,
      handleSpotCardTap,
      hasChosenNavProvider,
      openSpotActionMenu,
      handleStatusPillAction,
      jumpCalendarToToday,
      locateUserOnceOnMap,
      manualFetchOpeningHours,
      markCategoryManuallySelected,
      moveIncludedSpot,
      moveSpot,
      openChainedRoute,
      openEditCurrentSpot,
      openNicknameModal,
      openSpotDetailFromList,
      openSpotModal,
      optimizeRouteOrder,
      pasteFromClipboardToLocation,
      pickCalendarDate,
      quickSwitchNickname,
      removeCabinetRecord,
      renderModalResolvedPreview,
      renderMultiStopPreviewBox,
      retryCurrentSpotOpeningHours,
      retryLastResolve,
      saveNickname,
      selectQuickImportCategory,
      selectResolveCandidate,
      selectRole,
      selectSpot,
      setMobileExpandedPane,
      setMobileSheetDetent,
      setMobileTab,
      setNavProvider,
      setPlannedDate,
      setQuickPlannedDate,
      setRoomName,
      setTravelMode,
      shiftCalendarMonth,
      showStatusPill,
      showToast,
      startInlineRoleRename,
      switchToRoom,
      toggleDatePickerPopover,
      toggleJoinRoomInlineBox,
      toggleMemoryEditUnlock,
      toggleMenuSpotCheck,
      toggleMenuSpotVote,
      toggleModalAdvancedAccordion,
      togglePendingRouteStop,
      togglePreviewWeeklyHours,
      toggleRoleSwitcherPopover,
      toggleSpotCheck,
      toggleSyncStatusPopover,
      toggleVote,
      undoDeleteSpot,
      undoOptimizeRouteOrder,
      updatePendingRouteStopName,
      zoomInteractiveMap
    });

    // 除錯與自動化檢測介面
    window.__DATE_MAP__ = {
      getState: () => state,
      getOrderedSpots,
      renderAll,
      getCarousel: () => detailCarousel,
      getSheet: () => sheetController,
      getVrrDiagnostics,
      getHapticDiagnostics,
      applyRubberBand,
      createVelocityTracker,
      formatPriceDisplay,
      normalizePriceLevel,
      formatSpotHoursDisplay,
      stripLeadingWeekdayPrefix,
      openLgScrubPicker,
      closeLgScrubPicker,
      normalizeSpotCategoryLabel,
      getRoles: () => state.roles,
      getActiveRoleId,
      getCabinet: loadTripCabinet,
      isMemoryReadOnly,
      switchToRoom,
      cloneTripAsNewRoom,
      toggleMemoryEditUnlock,
      reorderIncludedByIds,
      isMotionBusy,
      applyDetailDragDepth,
      playDetailDepthRise,
      cancelActiveMapCamera,
      setNavProvider,
      extractTaiwanDistrict,
      detectPlatformCapabilities,
      computeRoomFingerprint,
      applyRemoteRoomSnapshot,
      syncActiveRoomMeta,
      setRoomName,
      getCurrentRoomName,
      animateNewMapPinsEntrance,
      parseShareIntentFromSearch,
      startShareQuickImport,
      findDuplicateSpotInCurrentRoom,
      getPrefetchCache: () => prefetchCache,
      getGoogleMapDiagnostics: () => ({
        mapId: MAP_ID,
        loadState: gmapApiLoadState,
        activeMapEngine,
        hasImportLibrary: Boolean(window.google && window.google.maps && typeof window.google.maps.importLibrary === 'function'),
        hasAdvancedMarkerCtor: typeof gmapAdvancedMarkerCtor === 'function',
        markersCount: gmapMarkers.length,
        selectedMarkerZIndex: (gmapMarkers.find((m) => m && m.__spotId === state.selectedId) || {}).zIndex || null,
        lastPinBounceMeta,
        getMarkerPinAnimationsCount: (spotId) => {
          const m = gmapMarkers.find((mk) => mk && mk.__spotId === spotId && mk.content);
          const el = (m && m.content && m.content.querySelector('.pin-badge'))
            || document.querySelector(`#interactiveMap [data-pin-spot-id="${spotId}"]`);
          return el && typeof el.getAnimations === 'function' ? el.getAnimations().length : 0;
        }
      })
    };

    initModularControllers();
    initUnifiedMotionEngine();
    initApp();