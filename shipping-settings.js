(() => {
  const profiles = {
    pear: {
      description: "同一地址合併計算。牛奶梨一般禮盒每滿 3 盒算一箱。",
      groupSize: 3,
      tiers: [
        { label: "1 盒", max: 1, main: 150, island: 300 },
        { label: "2 盒", max: 2, main: 250, island: 350 },
      ],
      full: { label: "每滿一箱", main: 0, island: 400 },
    },
    mikan: {
      description: "同一地址合併計算。十斤 1 盒等同五斤 2 盒，30 斤 1 箱等同五斤 6 盒。",
      groupSize: 6,
      tiers: [
        { label: "1～2 盒", max: 2, main: 150, island: 300 },
        { label: "3～4 盒", max: 4, main: 200, island: 350 },
        { label: "5 盒", max: 5, main: 250, island: 350 },
      ],
      full: { label: "每滿一箱", main: 0, island: 400 },
    },
  };
  const form = document.getElementById("shipping-settings-form");
  const selector = document.getElementById("shipping-profile");
  const five = document.getElementById("shipping-five");
  const ten = document.getElementById("shipping-ten");
  const thirty = document.getElementById("shipping-thirty");
  const drafts = new Map();
  let baseRates = defaultSeasonalShippingRates();

  function renderProfile() {
    const profile = profiles[selector.value];
    const mikan = selector.value === "mikan";
    document.getElementById("shipping-description").textContent = profile.description;
    document.getElementById("shipping-five-label").textContent = mikan ? "五斤盒數" : "一般禮盒盒數";
    document.getElementById("shipping-ten-field").hidden = !mikan;
    ten.disabled = !mikan;
    document.getElementById("shipping-thirty-field").hidden = !mikan;
    thirty.disabled = !mikan;
    document.getElementById("shipping-rates").innerHTML = [...profile.tiers, profile.full].map((rate, index) =>
      [["本島", "main"], ["離島", "island"]].map(([region, key]) => {
        const name = `${key}-${index}`;
        const value = drafts.get(`${selector.value}-${name}`) ?? baseRates[selector.value][key][index];
        return `<label>${region} ${rate.label}<input class="form-control" data-shipping-rate name="${name}" type="number" min="0" max="1000000" step="1" value="${value}" required ${key === "main" && index === profile.tiers.length ? "readonly" : ""}></label>`;
      }).join("")
    ).join("");
    updateEstimate();
  }

  function updateEstimate() {
    const output = document.getElementById("shipping-estimate");
    if (!form.checkValidity()) {
      output.textContent = "請輸入有效的盒數與運費金額。";
      return;
    }
    const profile = profiles[selector.value];
    const equivalent = five.valueAsNumber + (ten.disabled ? 0 : ten.valueAsNumber * 2 + thirty.valueAsNumber * 6);
    const full = Math.floor(equivalent / profile.groupSize);
    const remainder = equivalent % profile.groupSize;
    const region = document.getElementById("shipping-region").value;
    const fee = index => form.elements.namedItem(`${region}-${index}`).valueAsNumber;
    const total = full * fee(profile.tiers.length) +
      (remainder ? fee(profile.tiers.findIndex(tier => remainder <= tier.max)) : 0);
    const unit = selector.value === "mikan" ? "五斤等量 " : "";
    output.textContent = `運費 $ ${total.toLocaleString("zh-TW")}（${full} 整箱，剩${unit}${remainder} 盒）`;
  }

  form.addEventListener("submit", event => event.preventDefault());
  form.addEventListener("input", event => {
    if (event.target === selector) {
      renderProfile();
      return;
    }
    if (event.target.hasAttribute("data-shipping-rate")) {
      drafts.set(`${selector.value}-${event.target.name}`, event.target.value);
    }
    updateEstimate();
  });
  form.addEventListener("shipping-rates-loaded", event => {
    baseRates = event.detail || defaultSeasonalShippingRates();
    drafts.clear();
    renderProfile();
  });
  form.addEventListener("shipping-rates-requested", event => {
    const rates = defaultSeasonalShippingRates();
    for (const profile of Object.keys(rates)) {
      for (const region of ["main", "island"]) {
        rates[profile][region] = baseRates[profile][region].map((value, index) => {
          const draft = drafts.get(`${profile}-${region}-${index}`);
          return draft === "" ? NaN : draft === undefined ? value : Number(draft);
        });
      }
    }
    event.detail.rates = rates;
  });
  renderProfile();
})();
