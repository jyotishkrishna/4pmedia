(() => {
  const params = new URLSearchParams(window.location.search);
  const reference = params.get("ref") || "";
  const state = params.get("state") || "pending";
  const labels = {
    success: ["भुक्तानी सफल भयो", "Gateway transaction server बाट verify भएको छ।"],
    failed: ["भुक्तानी पूरा भएन", "Payment failed वा cancel भयो। आवश्यक भए नयाँ payment सुरु गर्नुहोस्।"],
    pending: ["भुक्तानी जाँच हुँदैछ", "Payment pending छ। केही समयपछि admin records refresh गर्नुहोस्।"],
    verification_failed: ["भुक्तानी verify हुन सकेन", "यो redirect मात्र हो; सुरक्षितताका लागि transaction सफल मानिएको छैन। Admin सँग सम्पर्क गर्नुहोस्।"],
  };
  const [title, message] = labels[state] || labels.pending;
  const card = document.querySelector(".result-card");
  if (card) card.dataset.state = labels[state] ? state : "pending";
  document.getElementById("result-title").textContent = title;
  document.getElementById("result-message").textContent = message;
  document.getElementById("payment-reference").textContent = reference || "—";
})();
