// Loads Razorpay Checkout (https://checkout.razorpay.com/v1/checkout.js) once, on first use.
const CHECKOUT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

export function loadRazorpay() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve(window.Razorpay);
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = CHECKOUT_SRC;
    script.async = true;
    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay failed to load')));
    script.onerror = () => {
      loading = null; // allow a retry, e.g. after the network comes back
      script.remove();
      reject(new Error('Razorpay failed to load'));
    };
    document.body.appendChild(script);
  });
  return loading;
}

// Opens Checkout for a server-created order. Resolves with Razorpay's success
// response ({ razorpay_order_id, razorpay_payment_id, razorpay_signature }),
// rejects with { cancelled: true } when the user closes it.
// onFailedAttempt is called for each failed attempt (the user can retry inside Checkout).
export async function openRazorpayCheckout(options, { onFailedAttempt } = {}) {
  const Razorpay = await loadRazorpay();
  return new Promise((resolve, reject) => {
    let settled = false;
    const rzp = new Razorpay({
      ...options,
      handler: (response) => {
        settled = true;
        resolve(response);
      },
      modal: {
        ...(options.modal || {}),
        ondismiss: () => {
          if (!settled) reject(Object.assign(new Error('cancelled'), { cancelled: true }));
        }
      }
    });
    rzp.on('payment.failed', (resp) => {
      if (onFailedAttempt) onFailedAttempt(resp?.error || {});
    });
    rzp.open();
  });
}
