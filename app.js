const STORAGE_KEY = 'mileage-plan-v1';
let cars = loadCars();
let activeId = null;

const $ = (selector, root = document) => root.querySelector(selector);
const formatMiles = value => `${Math.round(Number(value)).toLocaleString('en-GB')} mi`;
const formatMoney = value => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(value);
const prettyDate = value => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${value}T12:00:00`));
const today = () => new Date().toISOString().slice(0, 10);

function loadCars() {
  try { const data = JSON.parse(localStorage.getItem(STORAGE_KEY)); return Array.isArray(data) ? data : []; } catch { return []; }
}
function saveCars() { localStorage.setItem(STORAGE_KEY, JSON.stringify(cars)); }
function dayDiff(from, to) { return Math.max(0, Math.round((new Date(`${to}T12:00:00`) - new Date(`${from}T12:00:00`)) / 86400000)); }
function calc(car) {
  const duration = Math.max(1, dayDiff(car.pickupDate, car.endDate));
  const readings = [...car.readings].sort((a, b) => a.date.localeCompare(b.date));
  const latest = readings[readings.length - 1];
  const elapsed = Math.min(duration, dayDiff(car.pickupDate, latest.date));
  const driven = latest.mileage - car.pickupMileage;
  const expected = car.mileageLimit * elapsed / duration;
  const trend = driven - expected;
  const projected = elapsed ? driven / elapsed * duration : 0;
  return { duration, elapsed, latest, driven, expected, trend, projected, remaining: car.mileageLimit - driven };
}
function statusFor(info) {
  if (info.trend > Math.max(500, info.expected * .1)) return ['Over trend', 'over'];
  if (info.trend > 0) return ['Slightly ahead', 'watch'];
  return ['On track', 'good'];
}
function escapeHTML(value) { return String(value).replace(/[&<>'"]/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', "'":'&#39;', '"':'&quot;' })[character]); }
function suggestedWeeklyMiles(car, info = calc(car)) {
  if (info.elapsed >= 14 && info.driven > 0) return Math.round(info.driven / info.elapsed * 7);
  return Math.round(car.mileageLimit / info.duration * 7);
}
function simulationFor(car) {
  if (!car.simulation) car.simulation = { weeklyMiles: suggestedWeeklyMiles(car), oneOffTrips: [], recurringTrips: [] };
  car.simulation.oneOffTrips ||= []; car.simulation.recurringTrips ||= [];
  return car.simulation;
}
function addWeeks(date, weeks) { const next = new Date(`${date}T12:00:00`); next.setDate(next.getDate() + weeks * 7); return next.toISOString().slice(0, 10); }
function calculateSimulation(car) {
  const info = calc(car); const sim = simulationFor(car); const remainingDays = Math.max(0, dayDiff(info.latest.date, car.endDate));
  const oneOffMiles = sim.oneOffTrips.filter(trip => trip.date > info.latest.date && trip.date <= car.endDate).reduce((total, trip) => total + Number(trip.mileage), 0);
  const recurringMiles = sim.recurringTrips.reduce((total, trip) => { let mileage = 0; for (let occurrence = trip.startDate; occurrence <= trip.endDate && occurrence <= car.endDate; occurrence = addWeeks(occurrence, Number(trip.everyWeeks))) if (occurrence > info.latest.date) mileage += Number(trip.mileage); return total + mileage; }, 0);
  const weeklyMiles = Math.max(0, Number(sim.weeklyMiles) || 0); const baseMiles = weeklyMiles * remainingDays / 7;
  const projectedMileage = info.latest.mileage + baseMiles + oneOffMiles + recurringMiles;
  const allowanceEndMileage = car.pickupMileage + car.mileageLimit;
  return { info, sim, remainingDays, weeklyMiles, oneOffMiles, recurringMiles, baseMiles, projectedMileage, allowanceEndMileage, excess: Math.max(0, projectedMileage - allowanceEndMileage) };
}
function renderSimulation(id) {
  activeId = id; const car = cars.find(item => item.id === id); if (!car) return; const result = calculateSimulation(car); const suggestion = suggestedWeeklyMiles(car, result.info);
  $('#simulation-title').textContent = 'Plan the rest of your contract'; $('#simulation-car').textContent = `${car.registration} · ${result.remainingDays} days remaining`;
  const outcome = result.excess ? `${formatMiles(result.excess)} over allowance` : `${formatMiles(result.allowanceEndMileage - result.projectedMileage)} spare`;
  const outcomeClass = result.excess ? 'sim-over' : 'sim-safe';
  const tripRows = (trips, type) => trips.length ? trips.map(trip => `<li><span><b>${escapeHTML(trip.label || 'Trip')}</b><small>${type === 'oneoff' ? prettyDate(trip.date) : `${prettyDate(trip.startDate)} → ${prettyDate(trip.endDate)}, every ${trip.everyWeeks} week${Number(trip.everyWeeks) === 1 ? '' : 's'}`}</small></span><strong>${formatMiles(trip.mileage)}</strong><button class="text-button" data-remove-trip="${type}" data-trip-id="${trip.id}">Remove</button></li>`).join('') : '<li class="no-trips">No trips added yet.</li>';
  const scenarioPercent = Math.min(100, result.projectedMileage / result.allowanceEndMileage * 100);
  $('#simulation-content').innerHTML = `<div class="simulation-summary"><div class="sim-result ${outcomeClass}"><span>Simulated contract end</span><strong>${formatMiles(result.projectedMileage)}</strong><b>${outcome}</b></div><div class="sim-stat"><span>Potential excess charge</span><strong>${formatMoney(result.excess * car.overageFee)}</strong></div><div class="sim-stat"><span>Planned extra trips</span><strong>${formatMiles(result.oneOffMiles + result.recurringMiles)}</strong></div></div><div class="simulation-meter"><div><span>Simulated allowance use</span><strong>${scenarioPercent.toFixed(0)}%</strong></div><div class="meter"><span class="meter-fill sim-fill" style="width:${scenarioPercent}%"></span><span class="target-marker" style="left:100%"></span></div><p>Forecast includes your weekly baseline and every future trip below.</p></div><div class="simulation-grid"><section class="simulation-panel"><p class="eyebrow">Typical use</p><h3>Weekly mileage</h3><p class="panel-copy">Suggested from your recorded pace: <b>${formatMiles(suggestion)} / week</b>.</p><label class="sim-field">Miles per week<input id="sim-weekly-miles" type="number" min="0" value="${result.weeklyMiles}" /></label><button class="button button-quiet" id="apply-suggestion">Use suggested ${formatMiles(suggestion)} / week</button><p class="sim-calculation">Over the remaining contract, this adds <b>${formatMiles(result.baseMiles)}</b>.</p></section><section class="simulation-panel"><p class="eyebrow">One-off plans</p><h3>Add a large trip</h3><form id="oneoff-trip-form" class="trip-form"><input name="label" maxlength="40" placeholder="e.g. Scotland road trip" required /><input name="date" type="date" min="${result.info.latest.date}" max="${car.endDate}" required /><input name="mileage" type="number" min="1" placeholder="Miles" required /><button class="button button-primary" type="submit">Add trip</button></form><ul class="trip-list">${tripRows(result.sim.oneOffTrips, 'oneoff')}</ul></section><section class="simulation-panel"><p class="eyebrow">Repeat plans</p><h3>Add a recurring trip</h3><p class="panel-copy">Choose the first trip date; repeats follow the same weekday.</p><form id="recurring-trip-form" class="trip-form recurring-form"><label>Trip name<input name="label" maxlength="40" placeholder="e.g. Family visit" required /></label><div class="schedule-dates"><label>First trip<input name="startDate" type="date" min="${result.info.latest.date}" max="${car.endDate}" required /></label><label>Stop after<input name="endDate" type="date" min="${result.info.latest.date}" max="${car.endDate}" required /></label></div><label>How often<select name="everyWeeks"><option value="1">Every week</option><option value="2">Every 2 weeks</option><option value="3">Every 3 weeks</option><option value="4">Every 4 weeks</option><option value="6">Every 6 weeks</option><option value="8">Every 8 weeks</option><option value="12">Every 12 weeks</option></select></label><label>Miles each time<input name="mileage" type="number" min="1" placeholder="e.g. 260" required /></label><button class="button button-primary" type="submit">Add recurring trip</button></form><ul class="trip-list">${tripRows(result.sim.recurringTrips, 'recurring')}</ul></section></div>`;
}
function openSimulation(id) { renderSimulation(id); $('#simulation-dialog').showModal(); }
function mileageChart(car, info) {
  const maxMileage = Math.max(car.mileageLimit, info.driven * 1.08, 1);
  const pointFor = reading => {
    const elapsed = Math.min(info.duration, dayDiff(car.pickupDate, reading.date));
    const driven = reading.mileage - car.pickupMileage;
    return [elapsed / info.duration * 100, 92 - Math.max(0, driven) / maxMileage * 76];
  };
  const actual = [...car.readings].sort((a, b) => a.date.localeCompare(b.date)).map(pointFor);
  const line = actual.map(point => point.join(',')).join(' ');
  const finalPoint = actual[actual.length - 1];
  return `<svg viewBox="0 0 100 100" role="img" aria-label="Mileage compared with allowance over the contract"><line x1="0" y1="92" x2="100" y2="16" class="allowance-line"/><line x1="0" y1="92" x2="100" y2="92" class="chart-base"/><polyline points="${line}" class="actual-line"/>${actual.map((point, index) => `<circle cx="${point[0]}" cy="${point[1]}" r="${index === actual.length - 1 ? 2.8 : 1.5}" class="actual-point"/>`).join('')}<text x="1" y="12">${Math.round(car.mileageLimit / 1000)}k</text><text x="83" y="98">Contract end</text><text x="${Math.max(2, finalPoint[0] - 10)}" y="${Math.max(14, finalPoint[1] - 5)}">Actual</text></svg>`;
}
function render() {
  const empty = $('#empty-state'); const dashboard = $('#dashboard'); const grid = $('#car-cards');
  empty.hidden = cars.length > 0; dashboard.hidden = cars.length === 0; grid.innerHTML = '';
  cars.slice().sort((a,b) => a.registration.localeCompare(b.registration)).forEach(car => {
    const node = $('#car-card-template').content.cloneNode(true); const info = calc(car); const [label, cls] = statusFor(info);
    $('.registration', node).textContent = car.registration; $('.description', node).textContent = car.description;
    const status = $('.status', node); status.textContent = label; status.classList.add(cls);
    $('.latest-mileage', node).textContent = formatMiles(info.latest.mileage); $('.latest-date', node).textContent = `Recorded ${prettyDate(info.latest.date)}`;
    const actualPercent = Math.max(0, info.driven / car.mileageLimit * 100);
    const expectedPercent = Math.max(0, info.expected / car.mileageLimit * 100);
    $('.progress-value', node).textContent = `${actualPercent.toFixed(0)}%`;
    $('.meter-fill', node).style.width = `${Math.min(100, actualPercent)}%`;
    $('.target-marker', node).style.left = `${Math.min(100, expectedPercent)}%`;
    $('.allowance-detail', node).textContent = `${formatMiles(info.driven)} of ${formatMiles(car.mileageLimit)}`;
    $('.expected-progress', node).textContent = `Expected at last reading: ${expectedPercent.toFixed(0)}%`;
    $('.trend', node).textContent = info.trend <= 0 ? `${formatMiles(Math.abs(info.trend))} under` : `${formatMiles(info.trend)} over`; $('.forecast', node).textContent = formatMiles(info.projected + car.pickupMileage);
    $('.chart-note', node).textContent = `${formatMiles(info.remaining)} left`;
    $('.mini-chart', node).innerHTML = mileageChart(car, info);
    $('.add-reading-button', node).addEventListener('click', () => openReading(car.id));
    $('.simulation-button', node).addEventListener('click', () => openSimulation(car.id));
    $('.view-button', node).addEventListener('click', () => openDetail(car.id)); grid.append(node);
  });
}
function openCar(id = null) {
  const form = $('#car-form'); const car = cars.find(item => item.id === id); form.reset(); $('#car-error').textContent = ''; $('#car-id').value = id || '';
  $('#car-dialog-title').textContent = car ? 'Edit car' : 'Add a car';
  if (car) { $('#registration').value=car.registration; $('#description').value=car.description; $('#contract-months').value=car.contractMonths; $('#mileage-limit').value=car.mileageLimit; $('#overage-fee').value=car.overageFee; $('#pickup-date').value=car.pickupDate; $('#pickup-mileage').value=car.pickupMileage; $('#end-date').value=car.endDate; }
  $('#car-dialog').showModal();
}
function openDetail(id) {
  activeId = id; const car = cars.find(item => item.id === id); if (!car) return; const info = calc(car); const projectedOver = Math.max(0, info.projected - car.mileageLimit); const liability = projectedOver * car.overageFee;
  $('#detail-reg').textContent = car.registration; $('#detail-title').textContent = car.description;
  const history = [...car.readings].sort((a,b) => b.date.localeCompare(a.date)).map(r => `<tr><td>${prettyDate(r.date)}</td><td>${formatMiles(r.mileage)}</td><td>${r.isPickup ? '' : `<button class="text-button" data-delete-reading="${r.id}">Remove</button>`}</td></tr>`).join('');
  $('#detail-content').innerHTML = `<div class="detail-summary"><div class="summary-block"><span>On trend at last reading</span><strong>${info.trend <= 0 ? formatMiles(Math.abs(info.trend)) + ' under' : formatMiles(info.trend) + ' over'}</strong></div><div class="summary-block"><span>Projected end mileage</span><strong>${formatMiles(info.projected + car.pickupMileage)}</strong></div><div class="summary-block"><span>Potential excess charge</span><strong>${formatMoney(liability)}</strong></div></div><div class="detail-grid"><div><p class="eyebrow">Contract terms</p><ul class="terms-list"><li><span>Pickup</span><b>${prettyDate(car.pickupDate)} · ${formatMiles(car.pickupMileage)}</b></li><li><span>Planned end</span><b>${prettyDate(car.endDate)}</b></li><li><span>Length</span><b>${car.contractMonths} months</b></li><li><span>Allowance</span><b>${formatMiles(car.mileageLimit)}</b></li><li><span>Allowance remaining</span><b>${formatMiles(info.remaining)}</b></li><li><span>Excess fee</span><b>${formatMoney(car.overageFee)} / mile</b></li></ul></div><form id="reading-form" class="update-form"><h3>Record mileage</h3><label>Date<input id="reading-date" type="date" max="${today()}" value="${today()}" required></label><label>Odometer mileage<input id="reading-mileage" type="number" min="${car.pickupMileage}" required placeholder="e.g. 12045"></label><p class="form-error" id="reading-error"></p><button class="button button-primary" type="submit">Save reading</button></form></div><div class="history"><h3>Reading history</h3><table><thead><tr><th>Date</th><th>Odometer</th><th></th></tr></thead><tbody>${history}</tbody></table></div><div class="detail-actions"><button class="button button-quiet" id="edit-car">Edit car</button><button class="button danger" id="delete-car">Delete car</button></div>`;
  $('#detail-dialog').showModal();
}
function openReading(id) {
  const car = cars.find(item => item.id === id); if (!car) return;
  const latestMileage = Math.max(...car.readings.map(reading => reading.mileage));
  $('#quick-reading-car-id').value = id;
  $('#reading-dialog-car').textContent = `${car.registration} · latest: ${formatMiles(latestMileage)}`;
  $('#quick-reading-date').value = today();
  $('#quick-reading-date').max = today();
  $('#quick-reading-mileage').value = '';
  $('#quick-reading-mileage').min = latestMileage;
  $('#quick-reading-error').textContent = '';
  $('#reading-dialog').showModal();
  setTimeout(() => $('#quick-reading-mileage').focus(), 0);
}
function saveReading(id, date, mileage, error) {
  const car = cars.find(item => item.id === id); if (!car) return false;
  const latest = Math.max(...car.readings.map(reading => reading.mileage));
  if (date < car.pickupDate || mileage < latest) { error.textContent = date < car.pickupDate ? 'The reading date cannot be before pickup.' : 'Mileage cannot be lower than the latest recorded reading.'; return false; }
  car.readings.push({ id: crypto.randomUUID(), date, mileage }); saveCars(); return true;
}
function closeDialogs() { document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close()); }

document.addEventListener('click', event => { if (event.target.matches('[data-open-car]')) openCar(); if (event.target.matches('[data-close]')) event.target.closest('dialog').close(); });
$('#car-form').addEventListener('submit', event => { event.preventDefault(); const error = $('#car-error'); const data = { registration: $('#registration').value.trim().toUpperCase(), description: $('#description').value.trim(), contractMonths: +$('#contract-months').value, mileageLimit: +$('#mileage-limit').value, overageFee: +$('#overage-fee').value, pickupDate: $('#pickup-date').value, pickupMileage: +$('#pickup-mileage').value, endDate: $('#end-date').value }; if (data.endDate <= data.pickupDate) { error.textContent = 'The planned end date must be after the pickup date.'; return; } const existing = cars.find(car => car.id === $('#car-id').value); if (existing) { const pickupReading = existing.readings.find(r => r.isPickup) || existing.readings.find(r => r.date === existing.pickupDate && r.mileage === existing.pickupMileage); Object.assign(existing, data); if (pickupReading) Object.assign(pickupReading, { date: data.pickupDate, mileage: data.pickupMileage, isPickup: true }); } else cars.push({ id: crypto.randomUUID(), ...data, readings: [{ id: crypto.randomUUID(), date: data.pickupDate, mileage: data.pickupMileage, isPickup: true }] }); saveCars(); $('#car-dialog').close(); render(); });
$('#detail-content').addEventListener('submit', event => { if (event.target.id !== 'reading-form') return; event.preventDefault(); if (saveReading(activeId, $('#reading-date').value, +$('#reading-mileage').value, $('#reading-error'))) { openDetail(activeId); render(); } });
$('#quick-reading-form').addEventListener('submit', event => { event.preventDefault(); const id = $('#quick-reading-car-id').value; if (saveReading(id, $('#quick-reading-date').value, +$('#quick-reading-mileage').value, $('#quick-reading-error'))) { $('#reading-dialog').close(); render(); } });
$('#simulation-content').addEventListener('change', event => { if (event.target.id !== 'sim-weekly-miles') return; const car = cars.find(item => item.id === activeId); simulationFor(car).weeklyMiles = Math.max(0, Number(event.target.value) || 0); saveCars(); renderSimulation(activeId); render(); });
$('#simulation-content').addEventListener('submit', event => { if (!event.target.matches('.trip-form')) return; event.preventDefault(); const car = cars.find(item => item.id === activeId); const sim = simulationFor(car); const form = new FormData(event.target); const common = { id: crypto.randomUUID(), label: form.get('label').trim(), mileage: Number(form.get('mileage')) }; if (event.target.id === 'oneoff-trip-form') sim.oneOffTrips.push({ ...common, date: form.get('date') }); else { const startDate = form.get('startDate'); const endDate = form.get('endDate'); if (endDate < startDate) { alert('The recurring trip end date must be after its start date.'); return; } sim.recurringTrips.push({ ...common, startDate, endDate, everyWeeks: Number(form.get('everyWeeks')) }); } saveCars(); renderSimulation(activeId); render(); });
$('#simulation-content').addEventListener('click', event => { const car = cars.find(item => item.id === activeId); if (event.target.id === 'apply-suggestion') { simulationFor(car).weeklyMiles = suggestedWeeklyMiles(car); saveCars(); renderSimulation(activeId); render(); } const type = event.target.dataset.removeTrip; if (type) { const list = type === 'oneoff' ? simulationFor(car).oneOffTrips : simulationFor(car).recurringTrips; const index = list.findIndex(trip => trip.id === event.target.dataset.tripId); if (index !== -1) { list.splice(index, 1); saveCars(); renderSimulation(activeId); render(); } } });
$('#detail-content').addEventListener('click', event => { const car = cars.find(item => item.id === activeId); if (event.target.id === 'edit-car') { $('#detail-dialog').close(); openCar(activeId); } if (event.target.id === 'delete-car' && confirm(`Delete ${car.registration} and all its readings?`)) { cars = cars.filter(item => item.id !== activeId); saveCars(); $('#detail-dialog').close(); render(); } const readingId = event.target.dataset.deleteReading; const reading = car.readings.find(r => r.id === readingId); if (readingId && !reading?.isPickup && car.readings.length > 1 && confirm('Remove this mileage reading?')) { car.readings = car.readings.filter(r => r.id !== readingId); saveCars(); openDetail(activeId); render(); } });
$('#export-button').addEventListener('click', () => { const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), cars }, null, 2)], { type: 'application/json' }); const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `mileage-plan-${today()}.json` }); link.click(); URL.revokeObjectURL(link.href); });
$('#import-input').addEventListener('change', async event => { const file = event.target.files[0]; if (!file) return; try { const parsed = JSON.parse(await file.text()); const imported = Array.isArray(parsed) ? parsed : parsed.cars; if (!Array.isArray(imported) || !imported.every(car => car.id && Array.isArray(car.readings))) throw new Error(); imported.forEach(car => { const pickup = car.readings.find(r => r.date === car.pickupDate && Number(r.mileage) === Number(car.pickupMileage)); if (pickup) pickup.isPickup = true; }); if (!confirm(`Replace your current ${cars.length} car(s) with ${imported.length} imported car(s)?`)) return; cars = imported; saveCars(); closeDialogs(); render(); } catch { alert('That file does not look like a valid Mileage Plan backup.'); } finally { event.target.value = ''; } });
render();
