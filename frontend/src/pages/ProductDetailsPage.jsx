import { useLanguage } from '../context/LanguageContext';
import React, { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { toast } from "react-hot-toast";
import { galleryService } from "../api/galleryService";
import { useCart } from "../context/CartContext";
import { useAuth } from "../context/AuthContext";
import { userService } from "../api/userService";
import ProductReviewPanel from "../components/ProductReviewPanel";
import { hexToColorName } from "../utils/colorUtils";
import SeoHead from "../seo/SeoHead.jsx";
import Dialog from "../components/Dialog";
import api from "../api/axios";

const PriceINR = ({ amount }) => <span className="font-semibold">₹{Number(amount || 0).toLocaleString("en-IN")}</span>;
const recentKey = 'petals-recent-designs';
function viewProduct(product) {
  try {
    const recent = JSON.parse(sessionStorage.getItem(recentKey) || '[]');
    const id = product.id || product._id;
    const previous = Array.isArray(recent) ? recent.filter((item) => item.id !== id).slice(0, 4) : [];
    sessionStorage.setItem(recentKey, JSON.stringify([{ id, name: product.name }, ...previous]));
    return previous;
  } catch { return []; }
}

const defaultCustomization = {
  mainColor: "#ff0000",
  secondaryColor: "#ffffff",
  stones: false,
  beads: false,
  quantity: 1,
  referenceName: "",
  referencePreview: "",
  referenceFile: null,
  referenceImageId: '',
  notes: "",
};

const ProductDetailsPage = () => {
  const { t } = useLanguage();
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, updateUser, isAuthenticated } = useAuth();
  const { addItem } = useCart();

  const [product, setProduct] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [custom, setCustom] = useState(defaultCustomization);
  const [whatsappPopupUrl, setWhatsappPopupUrl] = useState(null);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [recent, setRecent] = useState([]);
  const [contactInfo, setContactInfo] = useState({ phone: user?.phoneNumber || user?.mobile || "", address: user?.address || "" });

  useEffect(() => {
    if (user) {
      setContactInfo({ phone: user.phoneNumber || user.mobile || "", address: user.address || "" });
    }
  }, [user]);

  const [isDarkMode, setIsDarkMode] = useState(() => document.documentElement.classList.contains("dark"));

  useEffect(() => {
    const observer = new MutationObserver(() => setIsDarkMode(document.documentElement.classList.contains("dark")));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    setZoom(false);
    const fetchProduct = async () => {
      setIsLoading(true);
      try {
        const data = await galleryService.getById(id);
        if (!active) return;
        setProduct(data);
        setRecent(viewProduct(data));
        setCustom(defaultCustomization);
      } catch (err) {
        if (active) { toast.error("Product not found"); navigate("/gallery"); }
      } finally {
        if (active) setIsLoading(false);
      }
    };
    fetchProduct();
    return () => { active = false; };
  }, [id, navigate]);

  const basePrice = product?.offerPrice && product?.badge === "Offer" ? product.offerPrice : product?.price || 0;
  const extrasPrice = (custom.stones ? 200 : 0) + (custom.beads ? 120 : 0);
  const totalPrice = (basePrice + extrasPrice) * custom.quantity;

  const [adding, setAdding] = useState(false);
  const handleAddToCart = async () => {
    if (adding) return;
    if (!isAuthenticated) {
      toast.error("Please login to add to cart");
      navigate("/login", { state: { from: `/product/${id}` } });
      return;
    }
    if (!product) return;
    setAdding(true);
    try {
      let referenceImageId = custom.referenceImageId;
      if (custom.referenceFile && !referenceImageId) {
        const form = new FormData();
        form.append('image', custom.referenceFile);
        const { data } = await api.post('/orders/reference', form);
        referenceImageId = data.id;
        setCustom((current) => current.referenceFile === custom.referenceFile ? { ...current, referenceImageId } : current);
      }
      await addItem({
        productId: product._id,
        quantity: custom.quantity,
        customization: {
          mainColor: custom.mainColor,
          secondaryColor: custom.secondaryColor,
          stones: custom.stones,
          beads: custom.beads,
          notes: custom.notes,
          ...(referenceImageId ? { referenceImageId, hasReferencePhoto: true } : {}),
        }
      });
      toast.success("Added to cart");
    } catch (error) {
      toast.error(error.response?.data?.message || "Could not add to cart");
    } finally { setAdding(false); }
  };

  const handleReference = async (file) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      toast.error('Choose a JPEG, PNG or WebP image no larger than 5 MB.'); return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      const pixels = bitmap.width * bitmap.height; bitmap.close();
      if (pixels > 20000000) throw new Error('Image too large');
    } catch { toast.error('This image could not be read, or is too large.'); return; }
    const reader = new FileReader();
    reader.onload = (event) => setCustom((current) => ({
      ...current, referenceName: file.name, referencePreview: event.target?.result || "",
      referenceFile: file, referenceImageId: '',
    }));
    reader.readAsDataURL(file);
  };

  const handleBuyNow = () => {
    if (!isAuthenticated) {
      toast.error("Please login to order products");
      navigate("/login", { state: { from: `/product/${id}` } });
      return;
    }
    if (!contactInfo.phone || !contactInfo.address) {
       setShowAddressModal(true);
       return;
    }
    proceedToWhatsApp(contactInfo.phone, contactInfo.address);
  };

  const proceedToWhatsApp = async (phone, address) => {
    if (!product) return;

    // Attempt to update profile if logged in but missing these details
    if (user && (!user.phoneNumber || !user.address)) {
      try {
        const updated = await userService.updateProfile({ phoneNumber: phone, address });
        if (updateUser) updateUser(updated);
      } catch (e) {
        console.error("Failed to update profile", e);
      }
    }

    const color1 = hexToColorName(custom.mainColor);
    const color2 = hexToColorName(custom.secondaryColor);

    // Resolve absolute product image URL
    const rawImage = product.image || "";
    const imageUrl = rawImage
      ? rawImage.startsWith("http")
        ? rawImage
        : `${window.location.origin}${rawImage}`
      : "";

    // Price breakdown
    const stonesExtra = custom.stones ? 200 : 0;
    const beadsExtra = custom.beads ? 120 : 0;

    let message = `*Midhunya’s Petals — New order*\n\n`;
    message += `Hello! I would like to place an order.\n\n`;

    // Product image prominently at top
    if (imageUrl) {
      message += ` *Product Photo:*\n${imageUrl}\n\n`;
    }

    message += ` *Product:* ${product.name}\n`;
    message += ` *Category:* ${product.category || "Flowers"}\n\n`;

    // Price breakdown
    message += ` *Price Breakdown:*\n`;
    message += `   Base Price:     ₹${basePrice.toLocaleString("en-IN")}\n`;
    if (stonesExtra) message += `   + Stones:       ₹200\n`;
    if (beadsExtra)  message += `   + Beads:        ₹120\n`;
    if (custom.quantity > 1) message += `   Unit Total:     ₹${(basePrice + stonesExtra + beadsExtra).toLocaleString("en-IN")}\n`;
    message += `    Quantity:    ${custom.quantity}\n`;
    message += `   *Order Total:  ₹${totalPrice.toLocaleString("en-IN")}*\n\n`;

    // Customization
    message += ` *Customization:*\n`;
    message += `   Primary Colour:   ${color1}\n`;
    message += `   Secondary Colour: ${color2}\n`;
    if (custom.stones) message += `    Stones Added\n`;
    if (custom.beads)  message += `    Beads Added\n`;
    if (custom.notes)  message += `    Note: ${custom.notes}\n`;

    // Customer details
    if (user) message += `\n *Customer:* ${user.name}\n *Email:* ${user.email}\n`;
    message += ` *Phone:* ${phone}\n`;
    message += ` *Delivery Address:* ${address}\n`;

    setWhatsappPopupUrl(`https://wa.me/919942071721?text=${encodeURIComponent(message)}`);
    setShowAddressModal(false);
  };

  if (isLoading) {
    return <div className="min-h-screen grid place-items-center"><div className="animate-spin h-10 w-10 border-4 border-[#254F3C] border-t-transparent rounded-full"></div></div>;
  }

  if (!product) return null;

  return (
    <div className={`min-h-screen pt-24 pb-12 transition-colors ${isDarkMode ? "bg-[#141D18] text-[#F8F7F2]" : "bg-[#F8F7F2] text-[#24382F]"}`}>
      <SeoHead
        seoOverride={{
          metaTitle: `${product.name} - MIDHUNYAS Petals | Flower Shop Karur`,
          metaDescription: product.description || `View ${product.name}, a flower design from Midhunyas Petals in Karur.`,
          keywords: `${product.name}, ${product.category}, flower shop karur, bouquet karur, MIDHUNYAS petals`,
          ogImage: product.image || '',
          ogTitle: `${product.name} - MIDHUNYAS Petals`,
          schemaType: 'Product',
        }}
        product={product}
        breadcrumbs={[
          { name: 'Home', url: '/' },
          { name: 'Gallery', url: '/gallery' },
          { name: product.name },
        ]}
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">

        {/* Breadcrumbs */}
        <nav className="flex text-sm font-medium text-[#81747A] mb-8">
          <button onClick={() => navigate("/")} className="hover:text-[#254F3C] transition">{t("Home")}</button>
          <span className="mx-2">/</span>
          <button onClick={() => navigate("/gallery")} className="hover:text-[#254F3C] transition">{t("Gallery")}</button>
          <span className="mx-2">/</span>
          <span className={isDarkMode ? "text-[#F8F7F2]" : "text-[#24382F]"}>{product.name}</span>
        </nav>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
          {/* Left: Image Viewer */}
          <div className="relative rounded-3xl overflow-hidden shadow-2xl bg-white aspect-[4/5] group border border-[#D7DDD4] dark:border-[#3F5144]">
            {product.image ? (
              <button type="button" className="w-full h-full block" aria-label={`Enlarge photo of ${product.name}`} onClick={() => setZoom(true)}><img
                src={product.image}
                alt={product.name}
                loading="eager"
                decoding="async"
                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110 image-enhanced"
              /></button>
            ) : (
              <div className="w-full h-full grid place-items-center bg-[#E9EEE5] text-[#81747A]">No Image Available</div>
            )}
            {product.badge && product.badge !== "Normal" && (
              <span className={`absolute top-4 left-4 rounded-md px-3 py-1.5 text-xs font-bold uppercase tracking-wider text-white shadow-md ${product.badge === "Offer" ? "bg-[#254F3C]" : "bg-[#78836B]"}`}>
                {product.badge}
              </span>
            )}
          </div>

          {/* Right: Product Details */}
          <div className="flex flex-col">
            <span className={`inline-block w-fit rounded-full px-4 py-1 text-xs font-bold uppercase tracking-widest ${isDarkMode ? "bg-[#254F3C]/30 text-[#D5B36C]" : "bg-[#F5EAE9] text-[#254F3C]"}`}>
              {product.category}
            </span>
            <h1 className="mt-4 text-4xl font-extrabold tracking-tight">{product.name}</h1>

            {product.analytics?.reviewCount > 0 && <div className="mt-4 flex items-center gap-4">
              <div className="flex items-center text-[#C5A15B]">
                <span className="text-lg"></span>
                <span className="ml-1 text-sm font-bold">{product.analytics?.averageRating || "0.0"}</span>
              </div>
              <span className={`text-sm ${isDarkMode ? "text-[#8E7A83]" : "text-[#81747A]"}`}>
                ({product.analytics?.reviewCount || 0} reviews)
              </span>
            </div>}

            <p className={`mt-6 text-base leading-relaxed ${isDarkMode ? "text-[#C9B8BF]" : "text-[#51454B]"}`}>
              {product.description || "No description provided."}
            </p>

            <div className="mt-8 flex items-baseline gap-4">
              <span className="text-4xl font-black text-[#254F3C] dark:text-[#D5B36C]">
                <PriceINR amount={basePrice} />
              </span>
              {product.offerPrice && product.badge === "Offer" && (
                <span className="text-xl font-medium text-[#81747A] line-through">
                  ₹{product.price?.toLocaleString("en-IN")}
                </span>
              )}
            </div>

            {/* Customizations */}
            <div className={`mt-8 rounded-2xl border p-6 shadow-sm ${isDarkMode ? "border-[#3F5144] bg-[#1D2921]/50" : "border-[#D7DDD4] bg-white"}`}>
              <h3 className="text-lg font-bold mb-4">Personalize Your Order</h3>

              <div className="grid grid-cols-2 gap-6 mb-6">
                {[["mainColor", "Primary Color"], ["secondaryColor", "Secondary Color"]].map(([field, label]) => (
                  <label key={field} className="text-sm font-semibold flex flex-col gap-2">
                    {label}
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        value={custom[field]}
                        onChange={(e) => setCustom(c => ({ ...c, [field]: e.target.value }))}
                        className="h-10 w-12 cursor-pointer rounded-lg border-0 bg-transparent p-0"
                      />
                      <span className={`font-mono text-xs ${isDarkMode ? "text-[#8E7A83]" : "text-[#81747A]"}`}>{custom[field]}</span>
                    </div>
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-4 mb-6">
                {[["stones", "Add Stones", 200], ["beads", "Add Beads", 120]].map(([field, label, price]) => (
                  <button
                    key={field}
                    onClick={() => setCustom(c => ({ ...c, [field]: !c[field] }))}
                    className={`rounded-xl border-2 p-3 text-left transition-all ${custom[field] ? "border-[#254F3C] bg-[#F5EAE9] text-[#254F3C] dark:bg-[#24382F] dark:text-[#D5B36C]" : isDarkMode ? "border-[#3F5144] text-[#F8F7F2] hover:border-[#D5B36C]" : "border-[#D7DDD4] bg-[#F8F7F2] hover:border-[#C5A15B]"}`}
                  >
                    <span className="block font-semibold text-sm">{label}</span>
                    <span className={`block text-xs mt-1 ${custom[field] ? "text-[#254F3C] dark:text-[#D5B36C]" : "text-[#78836B]"}`}>+₹{price}</span>
                  </button>
                ))}
              </div>

              <div className="mb-6">
                <label className={`flex w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 transition-colors ${isDarkMode ? "border-[#3F5144] hover:border-[#D5B36C]" : "border-[#D7DDD4] hover:border-[#C5A15B] bg-[#F8F7F2]"}`}>
                  <span className="text-2xl mb-2"></span>
                  <span className="text-sm font-medium">{custom.referenceName || "Choose a reference photo (optional)"}</span>
                  <span className="text-xs text-[#81747A] mt-1">Preview only. Send this image separately on WhatsApp.</span>
                  <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleReference(e.target.files?.[0])} className="sr-only" aria-label={t("Reference photo")} />
                </label>
              </div>

              <textarea
                value={custom.notes}
                onChange={(e) => setCustom(c => ({ ...c, notes: e.target.value }))}
                rows={3}
                maxLength={500}
                aria-label={t("Customisation notes")}
                placeholder={t("Any special requests or notes...")}
                className={`w-full resize-none rounded-xl border p-4 text-sm outline-none transition-shadow focus:ring-2 focus:ring-[#254F3C]/20 ${isDarkMode ? "border-[#3F5144] bg-[#141D18] text-[#F8F7F2]" : "border-[#D7DDD4] bg-[#F8F7F2] text-[#24382F]"}`}
              />
            </div>

            {/* Checkout Area */}
            <div className={`mt-8 sticky bottom-4 z-40 rounded-2xl border p-4 shadow-xl backdrop-blur-xl ${isDarkMode ? "border-[#3F5144] bg-[#1D2921]/90" : "border-[#D7DDD4] bg-white/90"}`}>
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <div className={`flex items-center justify-between overflow-hidden rounded-xl border w-full sm:w-32 h-12 ${isDarkMode ? "border-[#3F5144] bg-[#141D18]" : "border-[#D7DDD4] bg-[#F8F7F2]"}`}>
                  <button onClick={() => setCustom(c => ({ ...c, quantity: Math.max(1, c.quantity - 1) }))} className="px-4 py-2 hover:bg-black/5 transition">−</button>
                  <span className="font-bold">{custom.quantity}</span>
                  <button onClick={() => setCustom(c => ({ ...c, quantity: Math.min(99, c.quantity + 1) }))} className="px-4 py-2 hover:bg-black/5 transition">+</button>
                </div>

                <div className="flex w-full gap-3">
                  <button onClick={handleAddToCart} disabled={adding} className="flex-1 rounded-xl bg-[#254F3C] hover:bg-[#183D2B] px-6 h-12 font-bold text-white shadow-lg shadow-[#254F3C]/20 hover:-translate-y-0.5 transition-all">
                    Add to Cart • ₹{totalPrice.toLocaleString("en-IN")}
                  </button>
                  <button onClick={handleBuyNow} className="flex-1 rounded-xl bg-[#25D366] hover:bg-[#20ba59] px-6 h-12 font-bold text-white shadow-lg shadow-green-500/20 hover:-translate-y-0.5 transition-all">
                    WhatsApp Buy
                  </button>
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* Reviews Section */}
        <div className="mt-20">
          <ProductReviewPanel product={product} isDarkMode={isDarkMode} onReviewChange={() => {}} />
        </div>
        <section className="mt-10">
          <h2>{t("Caring for your flowers")}</h2>
          <p className="mt-2">For cut stems, trim the ends and place them in a clean vase with fresh water. Keep them away from direct sun and change the water daily.</p>
        </section>
        {recent.length > 0 && <section className="mt-10">
          <h2>{t("Recently viewed")}</h2>
          <ul className="mt-2 flex flex-wrap gap-4">{recent.map((item) => <li key={item.id}><Link className="text-link" to={`/product/${item.id}`}>{item.name}</Link></li>)}</ul>
        </section>}
      </div>

      <Dialog open={zoom} title={product.name} onClose={() => setZoom(false)}>
        <img src={product.image} alt={product.name} className="w-full max-h-[65vh] object-contain" />
      </Dialog>
      {whatsappPopupUrl && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={() => setWhatsappPopupUrl(null)}>
          <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-md rounded-3xl p-8 text-center shadow-2xl transform scale-100 animate-scaleIn ${isDarkMode ? "bg-[#1D2921] text-[#F8F7F2] border border-[#3F5144]" : "bg-white text-[#24382F] border border-[#D7DDD4]"}`}>
            <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-green-100 mb-4">
              <svg className="h-8 w-8 text-green-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
              </svg>
            </div>
            <h3 className="text-2xl font-black">Almost there!</h3>
            <p className={`mt-3 text-sm leading-relaxed ${isDarkMode ? "text-[#C9B8BF]" : "text-[#51454B]"}`}>
              After placing the order in WhatsApp, please verify and confirm your order by making a call to this number:
              <br/>
              <span className="font-bold text-xl text-[#254F3C] dark:text-[#D5B36C] mt-2 block">+91 9942071721</span>
            </p>
            <div className="mt-8 flex justify-center gap-4">
              <button onClick={() => setWhatsappPopupUrl(null)} className={`flex-1 rounded-xl px-5 py-3 font-semibold transition ${isDarkMode ? "bg-[#24382F] hover:bg-[#3F5144] text-white" : "bg-gray-100 hover:bg-gray-200 text-gray-700"}`}>{t("Cancel")}</button>
              <button onClick={() => { window.open(whatsappPopupUrl, "_blank", "noopener,noreferrer"); setWhatsappPopupUrl(null); }} className="flex-1 rounded-xl bg-[#25D366] px-5 py-3 font-semibold text-white shadow-lg shadow-green-600/30 hover:bg-[#20ba59] transition">{t("Open WhatsApp")}</button>
            </div>
          </div>
        </div>
      )}

      {showAddressModal && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm" onClick={() => setShowAddressModal(false)}>
          <div onClick={(e) => e.stopPropagation()} className={`w-full max-w-md rounded-3xl p-8 shadow-2xl transform scale-100 animate-scaleIn ${isDarkMode ? "bg-[#1D2921] text-[#F8F7F2] border border-[#3F5144]" : "bg-white text-[#24382F] border border-[#D7DDD4]"}`}>
            <h3 className="text-2xl font-black mb-2">Delivery Details</h3>
            <p className="text-sm text-[#81747A] mb-6">Please provide your contact information to proceed with the WhatsApp order.</p>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-semibold mb-1">Phone Number</label>
                <input
                  type="tel"
                  value={contactInfo.phone}
                  onChange={(e) => setContactInfo({...contactInfo, phone: e.target.value})}
                  className={`w-full rounded-xl border p-3 outline-none ${isDarkMode ? "border-[#3F5144] bg-[#141D18] text-white" : "border-[#D7DDD4] bg-[#F8F7F2]"}`}
                  placeholder={t("Enter your phone number")}
                />
              </div>
              <div>
                <label className="block text-sm font-semibold mb-1">Delivery Address</label>
                <textarea
                  value={contactInfo.address}
                  onChange={(e) => setContactInfo({...contactInfo, address: e.target.value})}
                  rows={3}
                maxLength={500}
                aria-label={t("Customisation notes")}
                  className={`w-full rounded-xl border p-3 outline-none resize-none ${isDarkMode ? "border-[#3F5144] bg-[#141D18] text-white" : "border-[#D7DDD4] bg-[#F8F7F2]"}`}
                  placeholder={t("Enter your complete delivery address")}
                />
              </div>
            </div>

            <div className="mt-8 flex justify-end gap-3">
              <button onClick={() => setShowAddressModal(false)} className="rounded-xl px-5 py-2.5 font-medium text-[#81747A] hover:bg-black/5 dark:hover:bg-white/5 transition">{t("Cancel")}</button>
              <button onClick={() => proceedToWhatsApp(contactInfo.phone, contactInfo.address)} className="rounded-xl bg-[#254F3C] hover:bg-[#183D2B] px-6 py-2.5 font-bold text-white transition disabled:opacity-50" disabled={!contactInfo.phone || !contactInfo.address}>{t("Continue")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductDetailsPage;
