import React, { useState, useEffect, useRef, useMemo } from 'react';
import { supabase } from './supabaseClient';
import { Search, MapPin, PlusCircle, Trash2, X, Upload, Camera, MessageCircle, Phone, ShieldAlert, Users, MousePointerClick, LayoutGrid, ArrowRight, CheckCircle2, UserCheck, Edit3, Download, Home, ShoppingBag, Calendar, LogOut, Link2, Check, RotateCcw, Flame, ChevronDown } from 'lucide-react';
import {
  HOME_PAGE_METADATA,
  HOME_PAGE_STRUCTURED_DATA,
  MARKETPLACE_CATEGORIES,
  canonicalUrl,
  categoryFromSlug,
  categoryPageMetadata,
  displayCategory,
  getListingImages,
  listingCondition,
  listingPageMetadata,
  slugify,
  SITE_URL,
} from './seo';
import {
  decodePathSegment,
  getListingIdFromPath,
  getRouteSelection,
  listingPath,
  PENDING_LISTING_LOGIN_KEY,
} from './routing';
import {
  getActiveListings,
  getListingStatus,
  getRecentListingsByCategory,
  isHotSaleListing,
  isListingVisible,
} from './listingUtils';
import ListingCard, { ImageSlider } from './components/ListingCard';
import ListingImage from './components/ListingImage';
import PrivacyPolicyPage from './components/PrivacyPolicyPage';
import SignInModal from './SignInModal';
import { requestLocalListingsApi } from './localListingsApi';
import { convertHeicToJpeg, isHeicImage } from './imageUtils.js';

function updateMeta(selector, attributes) {
  let element = document.head.querySelector(selector);
  if (!element) {
    element = document.createElement('meta');
    document.head.appendChild(element);
  }
  Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, value));
}

function updateLink(rel, href) {
  let element = document.head.querySelector(`link[rel="${rel}"]`);
  if (!element) {
    element = document.createElement('link');
    element.rel = rel;
    document.head.appendChild(element);
  }
  element.href = href;
}

function interceptNavigation(event, navigate) {
  if (
    event.button !== 0
    || event.metaKey
    || event.ctrlKey
    || event.shiftKey
    || event.altKey
    || (event.currentTarget.target && event.currentTarget.target !== '_self')
  ) return;

  event.preventDefault();
  navigate();
}

async function compressListingImage(file) {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error(`${file.name} is not a supported image.`);
  }

  const imageFile = isHeicImage(file) ? await convertHeicToJpeg(file) : file;
  const objectUrl = URL.createObjectURL(imageFile);
  let image;
  try {
    image = await new Promise((resolve, reject) => {
      const imageElement = new Image();
      imageElement.onload = () => resolve(imageElement);
      imageElement.onerror = () => reject(new Error('The image could not be decoded.'));
      imageElement.src = objectUrl;
    });
  } catch {
    throw new Error(`Could not process ${file.name}. Please choose a browser-supported image.`);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  const maxDimension = 1600;
  const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error(`Could not prepare ${file.name} for upload.`);

  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(image, 0, 0, width, height);

  const compressedBlob = await new Promise((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.82);
  });
  if (!compressedBlob) throw new Error(`Could not compress ${file.name}.`);

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'listing-image';
  return new File([compressedBlob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
}

const ASSIGNABLE_TEAM_ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'editor', label: 'Editor' },
  { value: 'responder', label: 'Responder' },
];

const CATEGORY_ICONS = {
  Construction: '🧱',
  Vehicles: '🚗',
  'Real Estate': '🏠',
  'Mobile Phones': '📱',
  Computers: '💻',
  Electronics: '🔌',
  'Home & Furniture': '🛋️',
  Fashion: '👗',
  Jobs: '💼',
};

export default function App() {
  const initialRoute = getRouteSelection(window.location.pathname);
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [userRole, setUserRole] = useState('user');
  const [isPrivacyPage, setIsPrivacyPage] = useState(window.location.pathname === '/privacy-policy');
  const [listings, setListings] = useState([]);
  const [hotSaleListings, setHotSaleListings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listingsError, setListingsError] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(initialRoute.category);
  const [selectedLocation, setSelectedLocation] = useState(initialRoute.location);
  const [sortMode, setSortMode] = useState('recommended');
  const [showAllListings, setShowAllListings] = useState(false);

  const [appMode, setAppMode] = useState('buysell');

  const [currentView, setCurrentView] = useState('marketplace'); // 'marketplace', 'admin-dashboard', 'my-dashboard'
  const [clickLogs, setClickLogs] = useState([]);
  const [selectedItem, setSelectedItem] = useState(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [pendingLoginListingId, setPendingLoginListingId] = useState(
    () => localStorage.getItem(PENDING_LISTING_LOGIN_KEY)
  );
  const [isSignInModalOpen, setIsSignInModalOpen] = useState(false);
  const [signInNotice, setSignInNotice] = useState('');
  const [signUpOnOpen, setSignUpOnOpen] = useState(false);

  // State for direct URL listing lookup & Undo feedback
  const [pendingUrlListingId, setPendingUrlListingId] = useState(
    () => getListingIdFromPath(window.location.pathname)
  );
  const [justMarkedSoldId, setJustMarkedSoldId] = useState(null);
  const [updatingSoldId, setUpdatingSoldId] = useState(null);
  const [updatingHotSaleId, setUpdatingHotSaleId] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const undoTimeoutRef = useRef(null);

  // State for date filter input inside Control Center (Defaults to today's date YYYY-MM-DD)
  const [clickDateFilter, setClickDateFilter] = useState(new Date().toISOString().split('T')[0]);

  // Screen Size Detection for Mobile vs PC Adjustments
  const [isMobile, setIsMobile] = useState(window.innerWidth < 768);

  // Team Roles State for Directory Management
  const [teamMembers, setTeamMembers] = useState([]);
  const [loadingTeamMembers, setLoadingTeamMembers] = useState(false);
  const [teamMembersError, setTeamMembersError] = useState('');
  const [updatingMemberId, setUpdatingMemberId] = useState(null);

  // Install Prompt State
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  // Post / Edit Modal States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newCategory, setNewCategory] = useState('Construction');
  const [newCity, setNewCity] = useState('Dhangadhi');
  const [newPhone, setNewPhone] = useState('');
  const [newNegotiable, setNewNegotiable] = useState(true);
  
  // Urgent & Custom Order States
  const [newUrgent, setNewUrgent] = useState(false);
  const [newOrder, setNewOrder] = useState('0');
  
  // Multiple Image Files & Existing Images State
  const [imageFiles, setImageFiles] = useState([]);
  const [existingImages, setExistingImages] = useState([]);
  const [posting, setPosting] = useState(false);

  // Role Assignment State inside Control Center
  const [targetEmail, setTargetEmail] = useState('');
  const [assignedRoleSelect, setAssignedRoleSelect] = useState('admin');
  const [updatingRole, setUpdatingRole] = useState(false);

  const categories = ['Construction', 'Vehicles', 'Real Estate', 'Mobile Phones', 'Computers', 'Electronics', 'Home & Furniture', 'Fashion', 'Jobs'];
  const locationOptions = useMemo(() => {
    const locations = new Map();
    listings.forEach((listing) => {
      if (listing.city) locations.set(slugify(listing.city), listing.city);
    });
    return [...locations.entries()].sort(([, a], [, b]) => a.localeCompare(b));
  }, [listings]);

  const changeAppMode = (mode) => {
    setAppMode(mode);
  };

  // Helper to sync browser URL with opened listing
  const openListingWithUrl = (item, { logClick = true, pushState = true } = {}) => {
    setActiveImageIndex(0);
    setSelectedItem(item);
    setCopiedLink(false);

    if (pushState && item?.id) {
      const targetPath = listingPath(item.id);
      if (window.location.pathname !== targetPath) {
        window.history.pushState({ listingId: item.id }, '', targetPath);
      }
    }

    if (logClick && item?.id) {
      if (import.meta.env.DEV) {
        requestLocalListingsApi(supabase, '/api/local/listing-clicks', {
          method: 'POST',
          body: { listingId: item.id },
        }).catch((error) => console.error('Error logging click:', error.message));
      } else {
        supabase.from('listing_clicks').insert([
          {
            listing_id: item.id,
            owner_id: item.user_id,
            viewer_id: user ? user.id : null,
            viewer_email: user ? user.email : 'Guest Visitor'
          }
        ]).then(({ error }) => {
          if (error) console.error('Error logging click:', error);
        });
      }
    }
  };

  const closeSelectedItemModal = () => {
    setSelectedItem(null);
    setCopiedLink(false);
    if (window.location.pathname.startsWith('/listing/')) {
      window.history.pushState({}, '', '/');
    }
  };

  // Register Service Worker & Handle Install Prompt safely on mount
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch((err) => {
          console.log('Service worker registration failed: ', err);
        });
      });
    }

    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);

    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    window.addEventListener('appinstalled', () => {
      setDeferredPrompt(null);
      console.log('App was successfully installed');
    });

    // Automatically sync offline queued listings when reconnected
    const handleOnlineSync = async () => {
      if (navigator.onLine) {
        const pendingQueue = JSON.parse(localStorage.getItem('offline_ad_queue') || '[]');
        if (pendingQueue.length > 0) {
          console.log('Back online! Syncing pending offline posts...');
          const failedQueue = [];
          for (const adPayload of pendingQueue) {
            try {
              if (import.meta.env.DEV) {
                await requestLocalListingsApi(supabase, '/api/local/listings', {
                  method: 'POST',
                  body: adPayload,
                });
              } else {
                const { error } = await supabase.from('listings').insert([adPayload]);
                if (error) throw error;
              }
            } catch (err) {
              console.error('Failed syncing offline ad:', err);
              failedQueue.push(adPayload);
            }
          }
          if (failedQueue.length > 0) {
            localStorage.setItem('offline_ad_queue', JSON.stringify(failedQueue));
            alert(`${failedQueue.length} offline ad(s) could not sync and remain saved for retry.`);
          } else {
            localStorage.removeItem('offline_ad_queue');
            alert('Your offline posted ads have been synced successfully!');
          }
          fetchListings();
        }
      }
    };

    window.addEventListener('online', handleOnlineSync);

    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (error) console.error('Error restoring auth session:', error.message);
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) fetchUserRole(currentUser.id);
      setAuthReady(true);
      fetchListings();

      if (session && window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname);
      }
    }).catch((error) => {
      console.error('Error restoring auth session:', error);
      setAuthReady(true);
      fetchListings();
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        fetchUserRole(currentUser.id);
      } else {
        setUserRole('user');
        setCurrentView('marketplace');
      }

      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname);
      }

      if (event !== 'INITIAL_SESSION') fetchListings();
    });

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('online', handleOnlineSync);
      if (undoTimeoutRef.current) clearTimeout(undoTimeoutRef.current);
      subscription.unsubscribe();
    };
  }, []);

  // Handle browser Back / Forward buttons for /listing/:id URLs
  useEffect(() => {
    const handlePopState = () => {
      const pathname = window.location.pathname;
      setIsPrivacyPage(pathname === '/privacy-policy');
      const urlId = getListingIdFromPath(pathname);
      if (urlId) {
        setSelectedItem(null);
        setPendingUrlListingId(urlId);
      } else {
        setSelectedItem(null);
        setPendingUrlListingId(null);
        const route = getRouteSelection(pathname);
        setSelectedCategory(route.category);
        setSelectedLocation(route.location);
        if (/^\/(category|location)\//.test(pathname)) changeAppMode('buysell');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [listings]);

  // Open listing directly when visiting /listing/:id
  useEffect(() => {
    if (!pendingUrlListingId || !authReady) return;

    if (!user) {
      const listingId = String(pendingUrlListingId);
      localStorage.setItem(PENDING_LISTING_LOGIN_KEY, listingId);
      setPendingLoginListingId(listingId);
      setSignInNotice('Please log in to view full listing details.');
      setIsSignInModalOpen(true);
      setPendingUrlListingId(null);
      window.history.replaceState({}, '', '/');
      return;
    }

    const matchedInState = listings.find((l) => String(l.id) === String(pendingUrlListingId));
    if (matchedInState) {
      openListingWithUrl(matchedInState, { logClick: true, pushState: false });
      setPendingUrlListingId(null);
      return;
    }

    if (!loading) {
      let active = true;
      const listingRequest = import.meta.env.DEV
        ? requestLocalListingsApi(supabase, `/api/local/listings/${encodeURIComponent(pendingUrlListingId)}`)
          .then(({ listing }) => ({ data: listing, error: null }))
          .catch((error) => ({ data: null, error }))
        : supabase
          .from('listings')
          .select('*')
          .eq('id', pendingUrlListingId)
          .single();
      listingRequest.then(({ data, error }) => {
          if (!active) return;
          if (!error && data) {
            openListingWithUrl(data, { logClick: true, pushState: false });
          } else if (error) {
            console.error('Error fetching direct listing:', error.message);
          }
          setPendingUrlListingId(null);
        });
      return () => {
        active = false;
      };
    }
  }, [pendingUrlListingId, listings, loading, authReady, user]);

  useEffect(() => {
    if (!authReady || !user || !pendingLoginListingId) return;

    localStorage.removeItem(PENDING_LISTING_LOGIN_KEY);
    setPendingLoginListingId(null);
    setIsSignInModalOpen(false);
    setSignInNotice('');
    setSelectedItem(null);
    setCurrentView('marketplace');
    setSelectedCategory('All');
    setSelectedLocation('');
    changeAppMode('buysell');

    const targetPath = listingPath(pendingLoginListingId);
    window.history.replaceState({ listingId: pendingLoginListingId }, '', targetPath);
    setPendingUrlListingId(pendingLoginListingId);
  }, [authReady, user, pendingLoginListingId]);

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      console.log(`User response to the install prompt: ${outcome}`);
      if (outcome === 'accepted') {
        setDeferredPrompt(null);
      }
    } else {
      alert('To install Kinmel:\n• On Mobile: Tap your browser menu (three dots) and select "Add to Home Screen" or "Install App".\n• On PC/Desktop: Click the install icon in your browser address bar.');
    }
  };

  async function fetchUserRole(userId) {
    try {
      const { data } = await supabase
        .from('user_roles')
        .select('role')
        .eq('id', userId)
        .single();

      if (data) {
        setUserRole(data.role.toLowerCase());
      }
    } catch (err) {
      setUserRole('user');
    }
  }

  async function fetchListings() {
    try {
      setLoading(true);
      setListingsError('');
      if (import.meta.env.DEV) {
        const { listings: data, hotSales } = await requestLocalListingsApi(
          supabase,
          '/api/local/listings'
        );
        setListings(data || []);
        setHotSaleListings((hotSales || []).filter(isHotSaleListing));
      } else {
        const { data, error } = await supabase
          .from('listings')
          .select('*')
          .order('created_at', { ascending: false });

        if (error) throw error;
        setListings(data || []);
        fetchHotSaleListings();
      }
    } catch (err) {
      console.error('Error fetching listings:', err.message);
      setListingsError(err.message || 'Could not load listings.');
    } finally {
      setLoading(false);
    }
  }

  async function fetchHotSaleListings() {
    try {
      if (import.meta.env.DEV) {
        const { hotSales } = await requestLocalListingsApi(supabase, '/api/local/listings');
        setHotSaleListings((hotSales || []).filter(isHotSaleListing));
        return;
      }

      const { data, error } = await supabase
        .from('listings')
        .select('*')
        .eq('is_hot_sale', true)
        .eq('is_approved', true)
        .or('status.ilike.Active,status.is.null')
        .not('category', 'ilike', 'Rental:%')
        .order('created_at', { ascending: false })
        .limit(6);

      if (error) throw error;
      setHotSaleListings((data || []).filter(isHotSaleListing));
    } catch (err) {
      console.error('Error fetching Hot Sales listings:', err.message);
      setHotSaleListings([]);
    }
  }

  async function fetchClickLogs() {
    try {
      if (import.meta.env.DEV) {
        const { clickLogs: data } = await requestLocalListingsApi(
          supabase,
          '/api/local/listing-clicks'
        );
        setClickLogs(data || []);
        return;
      }

      const { data, error } = await supabase
        .from('listing_clicks')
        .select(`
          id,
          created_at,
          viewer_id,
          viewer_email,
          listings (
            id,
            title,
            price,
            category,
            city,
            user_id
          )
        `)
        .order('created_at', { ascending: false });

      if (error) throw error;
      setClickLogs(data || []);
    } catch (err) {
      console.error('Error fetching click logs:', err.message);
    }
  }

  async function fetchTeamMembers() {
    try {
      setLoadingTeamMembers(true);
      setTeamMembersError('');

      const [rolesResult, invitationsResult] = await Promise.all([
        supabase
          .from('user_roles')
          .select('id, email, role')
          .neq('role', 'user')
          .order('role', { ascending: true }),
        supabase
          .from('team_invitations')
          .select('email, role')
          .eq('used', false)
          .order('email', { ascending: true }),
      ]);

      if (rolesResult.error) throw rolesResult.error;
      if (invitationsResult.error) throw invitationsResult.error;

      const members = rolesResult.data || [];
      const memberEmails = new Set(members.map((member) => member.email?.toLowerCase()));
      const pendingInvitations = (invitationsResult.data || [])
        .filter((invitation) => !memberEmails.has(invitation.email.toLowerCase()))
        .map((invitation) => ({
          ...invitation,
          id: `invite:${invitation.email}`,
          isPending: true,
        }));

      setTeamMembers([...members, ...pendingInvitations]);
    } catch (err) {
      console.error('Error fetching team members:', err.message);
      setTeamMembersError(err.message || 'Unable to load team roles.');
    } finally {
      setLoadingTeamMembers(false);
    }
  }

  const openSignInModal = () => {
    setSignUpOnOpen(false);
    setSignInNotice('');
    setIsSignInModalOpen(true);
  };

  const openSignUpModal = () => {
    setSignUpOnOpen(true);
    setSignInNotice('');
    setIsSignInModalOpen(true);
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    setUserRole('user');
    setCurrentView('marketplace');
    changeAppMode('buysell');
  };

  const handleCardClick = (item) => {
    if (!authReady) {
      const targetPath = listingPath(item.id);
      window.history.pushState({ listingId: item.id }, '', targetPath);
      setPendingUrlListingId(String(item.id));
      return;
    }

    if (!user) {
      const listingId = String(item.id);
      localStorage.setItem(PENDING_LISTING_LOGIN_KEY, listingId);
      setPendingLoginListingId(listingId);
      setSignInNotice('Please log in to view full listing details.');
      setIsSignInModalOpen(true);
      return;
    }

    openListingWithUrl(item, { logClick: true, pushState: true });
  };

  const scrollToBrowseListings = () => {
    window.requestAnimationFrame(() => {
      document.getElementById('browse-listings')?.scrollIntoView({ behavior: 'smooth' });
    });
  };

  const handleAllCategoriesNavigation = (event) => {
    interceptNavigation(event, () => {
      window.history.pushState({}, '', '/');
      setSearchTerm('');
      setSelectedCategory('All');
      setSelectedLocation('');
      setShowAllListings(true);
      changeAppMode('buysell');
      setCurrentView('marketplace');
      scrollToBrowseListings();
    });
  };

  const handleCategoryNavigation = (event, category) => {
    interceptNavigation(event, () => {
      const target = `/category/${slugify(category)}`;
      window.history.pushState({ category }, '', target);
      setSelectedCategory(category);
      setSelectedLocation('');
      setShowAllListings(false);
      changeAppMode('buysell');
      setCurrentView('marketplace');
      scrollToBrowseListings();
    });
  };

  const handleLocationNavigation = (event, city) => {
    interceptNavigation(event, () => {
      const target = `/location/${slugify(city)}`;
      window.history.pushState({ city }, '', target);
      setSelectedCategory('All');
      setSelectedLocation(slugify(city));
      setShowAllListings(false);
      changeAppMode('buysell');
      setCurrentView('marketplace');
    });
  };

  const handleHeaderCategoryChange = (event) => {
    const category = event.target.value;
    const target = category === 'All' ? '/' : `/category/${slugify(category)}`;
    window.history.pushState(category === 'All' ? {} : { category }, '', target);
    setSelectedCategory(category);
    setSelectedLocation('');
    setShowAllListings(category === 'All');
    changeAppMode('buysell');
    setCurrentView('marketplace');
    scrollToBrowseListings();
  };

  const handleHeaderLocationChange = (event) => {
    const citySlug = event.target.value;
    const city = locationOptions.find(([slug]) => slug === citySlug)?.[1];
    window.history.pushState(city ? { city } : {}, '', city ? `/location/${citySlug}` : '/');
    setSelectedCategory('All');
    setSelectedLocation(citySlug);
    setShowAllListings(false);
    changeAppMode('buysell');
    setCurrentView('marketplace');
  };

  const handleCopyListingLink = (item) => {
    const shareUrl = `${window.location.origin}/listing/${encodeURIComponent(item.id)}`;
    navigator.clipboard?.writeText(shareUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const getItemImages = (item) => {
    if (!item?.image_url) return ['https://images.unsplash.com/photo-1523275335684-37898b6baf30'];
    if (Array.isArray(item.image_url)) return item.image_url;
    if (typeof item.image_url === 'string') {
      try {
        const parsed = JSON.parse(item.image_url);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        return item.image_url.split(',').map(s => s.trim()).filter(Boolean);
      }
    }
    return [item.image_url];
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setNewTitle(item.title || '');
    setNewDescription(item.description || '');
    setNewPrice(item.price || '');
    setNewCity(item.city || 'Dhangadhi');
    setNewPhone(item.phone || '');
    setNewNegotiable(item.negotiable ?? true);
    setNewUrgent(item.is_urgent ?? false);
    setNewOrder(item.display_order ?? 0);
    const cleanCat = item.category?.replace(/^(Rental: |Buy\/Sell: )/, '') || 'Construction';
    setNewCategory(categories.includes(cleanCat) ? cleanCat : 'Construction');
    
    setExistingImages(getItemImages(item));
    setImageFiles([]);
    setIsModalOpen(true);
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setNewTitle('');
    setNewDescription('');
    setNewPrice('');
    setNewCity('Dhangadhi');
    setNewPhone('');
    setNewNegotiable(true);
    setNewUrgent(false);
    setNewOrder('0');
    setNewCategory('Construction');
    setExistingImages([]);
    setImageFiles([]);
    setIsModalOpen(true);
  };

  const handleRemoveExistingImage = (indexToRemove) => {
    setExistingImages(existingImages.filter((_, index) => index !== indexToRemove));
  };

  const handleRemoveNewFile = (indexToRemove) => {
    setImageFiles(imageFiles.filter((_, index) => index !== indexToRemove));
  };

  const handleNewImageSelection = (event) => {
    const selectedFiles = Array.from(event.currentTarget.files || []);
    if (selectedFiles.length > 0) {
      setImageFiles((currentFiles) => [...currentFiles, ...selectedFiles]);
    }
    event.currentTarget.value = '';
  };

  const handleSaveListing = async (e) => {
    e.preventDefault();
    if (!newTitle || !newPrice) return alert('Please fill in title and price!');

    try {
      setPosting(true);
      
      let imageUrls = [...existingImages];

      if (imageFiles && imageFiles.length > 0) {
        const newUploadedUrls = [];
        for (const file of imageFiles) {
          const compressedFile = await compressListingImage(file);
          const fileName = `${Math.random()}.jpg`;
          const { error: uploadError } = await supabase.storage
            .from('listing-images')
            .upload(fileName, compressedFile, { contentType: 'image/jpeg' });

          if (uploadError) throw uploadError;

          const { data: publicURLData } = supabase.storage
            .from('listing-images')
            .getPublicUrl(fileName);

          newUploadedUrls.push(publicURLData.publicUrl);
        }
        imageUrls = [...imageUrls, ...newUploadedUrls];
      }

      if (imageUrls.length === 0) {
        imageUrls = ['https://images.unsplash.com/photo-1523275335684-37898b6baf30'];
      }

      let finalCategory = newCategory;
      if (editingItem) {
        const prefix = editingItem.category?.startsWith('Rental:') ? 'Rental: ' : 'Buy/Sell: ';
        finalCategory = `${prefix}${newCategory}`;
      } else {
        finalCategory = `${appMode === 'rental' ? 'Rental: ' : 'Buy/Sell: '}${newCategory}`;
      }

      const isOwnerOrAdmin = userRole === 'owner' || userRole === 'admin' || userRole === 'editor';

      const payloadData = {
        title: newTitle,
        description: newDescription,
        price: parseFloat(newPrice),
        category: finalCategory,
        city: newCity,
        phone: newPhone,
        negotiable: newNegotiable,
        image_url: imageUrls,
        is_urgent: newUrgent,
        display_order: parseInt(newOrder) || 0,
        user_email: user?.email || 'Unknown User'
      };

      // Handle offline submission queue
      if (!navigator.onLine) {
        const offlineQueue = JSON.parse(localStorage.getItem('offline_ad_queue') || '[]');
        offlineQueue.push({
          ...payloadData,
          user_id: user ? user.id : null,
          is_approved: isOwnerOrAdmin,
          status: 'Active',
          sold_at: null,
          created_at: new Date().toISOString()
        });
        localStorage.setItem('offline_ad_queue', JSON.stringify(offlineQueue));
        
        alert('You are currently offline. Your ad has been saved locally and will automatically sync once you reconnect!');
        setIsModalOpen(false);
        setEditingItem(null);
        setImageFiles([]);
        setExistingImages([]);
        setPosting(false);
        return;
      }

      if (editingItem) {
        if (import.meta.env.DEV) {
          await requestLocalListingsApi(
            supabase,
            `/api/local/listings/${encodeURIComponent(editingItem.id)}`,
            { method: 'PATCH', body: payloadData }
          );
        } else {
          const { error } = await supabase.from('listings').update(payloadData).eq('id', editingItem.id);
          if (error) throw error;
        }
        alert('Listing updated successfully!');
      } else {
        payloadData.user_id = user?.id;
        payloadData.is_approved = isOwnerOrAdmin;
        payloadData.status = 'Active';
        payloadData.sold_at = null;

        if (import.meta.env.DEV) {
          await requestLocalListingsApi(supabase, '/api/local/listings', {
            method: 'POST',
            body: payloadData,
          });
        } else {
          const { error } = await supabase.from('listings').insert([payloadData]);
          if (error) throw error;
        }
        alert(isOwnerOrAdmin ? 'Listing published successfully!' : 'Ad submitted successfully! It will appear publicly after review.');
      }

      setIsModalOpen(false);
      setEditingItem(null);
      setImageFiles([]);
      setExistingImages([]);
      fetchListings();
    } catch (err) {
      alert('Error saving listing: ' + err.message);
    } finally {
      setPosting(false);
    }
  };

  const handleApproveListing = async (id) => {
    try {
      if (import.meta.env.DEV) {
        await requestLocalListingsApi(
          supabase,
          `/api/local/listings/${encodeURIComponent(id)}`,
          { method: 'PATCH', body: { is_approved: true } }
        );
      } else {
        const { error } = await supabase
          .from('listings')
          .update({ is_approved: true })
          .eq('id', id);
        if (error) throw error;
      }
      setListings(listings.map(l => l.id === id ? { ...l, is_approved: true } : l));
    } catch (err) {
      alert('Error approving listing: ' + err.message);
    }
  };

  const handleToggleStatus = async (item, targetStatus = null) => {
    const newStatus = targetStatus || (item.status === 'Sold' ? 'Active' : 'Sold');
    const updatePayload = { 
      status: newStatus,
      sold_at: newStatus === 'Sold' ? new Date().toISOString() : null
    };

    try {
      setUpdatingSoldId(item.id);
      if (import.meta.env.DEV) {
        await requestLocalListingsApi(
          supabase,
          `/api/local/listings/${encodeURIComponent(item.id)}`,
          { method: 'PATCH', body: updatePayload }
        );
      } else {
        const { error } = await supabase
          .from('listings')
          .update(updatePayload)
          .eq('id', item.id);
        if (error) throw error;
      }

      const updatedItem = { ...item, ...updatePayload };
      setListings(listings.map(l => l.id === item.id ? updatedItem : l));
      if (selectedItem?.id === item.id) {
        setSelectedItem(updatedItem);
      }
      await fetchHotSaleListings();

      if (newStatus === 'Sold') {
        setJustMarkedSoldId(item.id);
        if (undoTimeoutRef.current) clearTimeout(undoTimeoutRef.current);
        undoTimeoutRef.current = setTimeout(() => {
          setJustMarkedSoldId(null);
        }, 20000);
      } else if (justMarkedSoldId === item.id) {
        setJustMarkedSoldId(null);
      }
    } catch (err) {
      alert('Error updating status: ' + err.message);
    } finally {
      setUpdatingSoldId(null);
    }
  };

  const handleToggleHotSale = async (item) => {
    if (!isAdmin) return;

    const isHotSale = !item.is_hot_sale;
    try {
      setUpdatingHotSaleId(item.id);
      if (import.meta.env.DEV) {
        await requestLocalListingsApi(
          supabase,
          `/api/local/listings/${encodeURIComponent(item.id)}`,
          { method: 'PATCH', body: { is_hot_sale: isHotSale } }
        );
      } else {
        const { error } = await supabase
          .from('listings')
          .update({ is_hot_sale: isHotSale })
          .eq('id', item.id);
        if (error) throw error;
      }

      setListings((current) => current.map((listing) => (
        listing.id === item.id ? { ...listing, is_hot_sale: isHotSale } : listing
      )));
      setSelectedItem((current) => (
        current?.id === item.id ? { ...current, is_hot_sale: isHotSale } : current
      ));
      await fetchHotSaleListings();
    } catch (err) {
      alert('Error updating Hot Sales selection: ' + err.message);
    } finally {
      setUpdatingHotSaleId(null);
    }
  };

  const handleDeleteListing = async (e, item) => {
    e.stopPropagation();
    const canDelete = isOwner || (user && item.user_id === user.id);
    if (!canDelete) return alert('Only the Owner or the listing author can delete this listing.');

    if (!confirm('Are you sure you want to delete this listing?')) return;

    try {
      if (import.meta.env.DEV) {
        await requestLocalListingsApi(
          supabase,
          `/api/local/listings/${encodeURIComponent(item.id)}`,
          { method: 'DELETE' }
        );
      } else {
        const { error } = await supabase.from('listings').delete().eq('id', item.id);
        if (error) throw error;
      }
      setListings(listings.filter(l => l.id !== item.id));
      await fetchHotSaleListings();
      if (selectedItem?.id === item.id) closeSelectedItemModal();
    } catch (err) {
      alert('Error deleting listing: ' + err.message);
    }
  };

  const handleAssignRoleFromApp = async (e) => {
    e.preventDefault();
    if (!isOwner) return alert('Only the Owner can assign roles.');
    const email = targetEmail.trim().toLowerCase();
    if (!email) return alert('Please enter an email address.');
    if (!ASSIGNABLE_TEAM_ROLES.some((role) => role.value === assignedRoleSelect)) {
      return alert('Please select a valid team role.');
    }

    try {
      setUpdatingRole(true);

      const { data: roleAssigned, error } = await supabase.rpc('assign_team_role_by_email', {
        p_email: email,
        p_role: assignedRoleSelect,
      });
      if (error) throw error;

      await fetchTeamMembers();
      setTargetEmail('');
      alert(
        roleAssigned
          ? `Successfully assigned the ${assignedRoleSelect} role to ${email}.`
          : `The ${assignedRoleSelect} role is ready for ${email} and will be applied when they first sign in.`
      );
    } catch (err) {
      alert('Error updating role: ' + err.message);
    } finally {
      setUpdatingRole(false);
    }
  };

  const handleUpdateMemberRole = async (member, newRole) => {
    if (!isOwner) return alert('Only the Owner can modify roles.');
    const memberRoles = member.isPending
      ? ASSIGNABLE_TEAM_ROLES.map((role) => role.value)
      : ['owner', ...ASSIGNABLE_TEAM_ROLES.map((role) => role.value), 'user'];
    if (!memberRoles.includes(newRole)) return alert('Please select a valid team role.');
    if (member.id === user?.id && member.role === 'owner' && newRole !== 'owner') {
      return alert('You cannot remove your own Owner role.');
    }

    try {
      setUpdatingMemberId(member.id);
      const { error } = member.isPending
        ? await supabase.rpc('assign_team_role_by_email', {
            p_email: member.email,
            p_role: newRole,
          })
        : await supabase.rpc('update_team_member_role', {
            p_target_id: member.id,
            p_role: newRole,
          });

      if (error) throw error;
      await fetchTeamMembers();
      alert(`Role for ${member.email} updated to ${newRole}.`);
    } catch (err) {
      alert('Error updating role: ' + err.message);
    } finally {
      setUpdatingMemberId(null);
    }
  };

  const handleDeleteTeamMember = async (member) => {
    if (!isOwner) return alert('Only the Owner can remove team members.');
    if (member.id === user?.id && member.role === 'owner') {
      return alert('You cannot remove your own Owner role.');
    }
    if (!confirm(`Remove ${member.role} access for ${member.email}?`)) return;

    try {
      const { error } = await supabase.rpc('remove_team_member', {
        p_target_id: member.isPending ? null : member.id,
        p_target_email: member.email,
      });

      if (error) throw error;
      await fetchTeamMembers();
      alert(`Role access removed for ${member.email}.`);
    } catch (err) {
      alert('Error removing member: ' + err.message);
    }
  };

  // Role Hierarchy Definitions
  const isOwner = userRole === 'owner';
  const isAdmin = userRole === 'admin' || isOwner;
  const isEditor = userRole === 'editor' || isAdmin;
  const isPrivileged = isOwner || isAdmin || isEditor || userRole === 'responder';

  const filteredListings = useMemo(() => {
    const query = searchTerm.toLowerCase();
    const now = Date.now();

    return listings.filter((item) => {
      if (!isListingVisible(item, { isPrivileged, now })) return false;

      const isRentalMode = appMode === 'rental';
      const itemIsRental = item.category?.startsWith('Rental:');

      if (!selectedLocation) {
        if (isRentalMode && !itemIsRental && item.category !== 'All') return false;
        if (!isRentalMode && itemIsRental) return false;
      }

      const matchesCategory = selectedCategory === 'All' || item.category?.includes(selectedCategory);
      const matchesLocation = !selectedLocation || slugify(item.city || '') === selectedLocation;
      const matchesSearch = item.title?.toLowerCase().includes(query) ||
                            item.city?.toLowerCase().includes(query);
      return matchesCategory && matchesLocation && matchesSearch;
    }).sort((a, b) => {
      if (sortMode === 'price-low') return (a.price ?? 0) - (b.price ?? 0);
      if (sortMode === 'price-high') return (b.price ?? 0) - (a.price ?? 0);
      if (sortMode === 'newest') return new Date(b.created_at) - new Date(a.created_at);

      if (a.is_urgent && !b.is_urgent) return -1;
      if (!a.is_urgent && b.is_urgent) return 1;

      const orderA = a.display_order ?? 0;
      const orderB = b.display_order ?? 0;
      if (orderA !== orderB) return orderA - orderB;

      return new Date(b.created_at) - new Date(a.created_at);
    });
  }, [listings, isPrivileged, appMode, selectedCategory, selectedLocation, searchTerm, sortMode]);

  const pendingListings = listings.filter(item => !item.is_approved);
  const myUserListings = listings.filter(item => user && item.user_id === user.id);
  const hotSaleCandidates = listings.filter((item) => (
    item.is_approved
    && String(item.status || 'Active').toLowerCase() === 'active'
    && !String(item.category || '').toLowerCase().startsWith('rental:')
  ));
  const activeFilteredListings = useMemo(
    () => getActiveListings(filteredListings),
    [filteredListings]
  );
  const heroItems = appMode === 'rental' ? activeFilteredListings : hotSaleListings;
  const categoryShowcases = useMemo(
    () => getRecentListingsByCategory(activeFilteredListings, MARKETPLACE_CATEGORIES),
    [activeFilteredListings]
  );
  const showHomeShowcases = (
    selectedCategory === 'All'
    && !selectedLocation
    && !searchTerm.trim()
    && !showAllListings
  );
  const showCategoryShowcases = appMode === 'buysell' && showHomeShowcases;
  const vehicleShowcase = showCategoryShowcases
    ? categoryShowcases.find(({ category }) => category === 'Vehicles')
    : null;
  const otherCategoryShowcases = vehicleShowcase
    ? categoryShowcases.filter(({ category }) => category !== 'Vehicles')
    : categoryShowcases;
  const recentRentalItems = appMode === 'rental' && showHomeShowcases
    ? [...activeFilteredListings]
      .sort((a, b) => {
        const timestampA = Date.parse(a.created_at ?? '');
        const timestampB = Date.parse(b.created_at ?? '');
        return (Number.isFinite(timestampB) ? timestampB : 0)
          - (Number.isFinite(timestampA) ? timestampA : 0);
      })
      .slice(0, 5)
    : [];
  const sideShowcaseItems = appMode === 'rental'
    ? recentRentalItems
    : vehicleShowcase?.listings || [];
  const renderListingCard = (item) => (
    <ListingCard
      key={item.id}
      item={item}
      images={getItemImages(item)}
      canModify={isEditor || (user && item.user_id === user.id)}
      canDelete={isOwner || (user && item.user_id === user.id)}
      isEditor={isEditor}
      onOpen={(event, listing) => interceptNavigation(
        event,
        () => handleCardClick(listing)
      )}
      onLocationClick={handleLocationNavigation}
      onEdit={openEditModal}
      onDelete={handleDeleteListing}
    />
  );
  const renderListingCollage = (items, badgeLabel, badgeClass, badgeIcon, isPriority = false) => {
    const [featuredItem, ...supportingItems] = items;
    if (!featuredItem) return null;
    const featuredItemLayout = supportingItems.length
      ? 'sm:col-span-1 sm:aspect-[1.05]'
      : 'sm:col-span-2 sm:aspect-[1.8]';

    return (
      <div className="relative mx-1 grid grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] items-start gap-2 sm:mx-2 sm:gap-3">
        <a
          href={`/listing/${encodeURIComponent(featuredItem.id)}`}
          onClick={(event) => interceptNavigation(event, () => handleCardClick(featuredItem))}
          className={`group relative col-span-2 block overflow-hidden rounded-2xl bg-slate-200 shadow-xl shadow-orange-950/15 aspect-[1.7] ${featuredItemLayout}`}
          aria-label={`View ${featuredItem.title}`}
        >
          <ListingImage
            src={getItemImages(featuredItem)[0] || '/logo.png'}
            alt={featuredItem.title}
            className="h-full w-full object-cover transition duration-700 group-hover:scale-105"
            loading={isPriority ? 'eager' : 'lazy'}
            fetchpriority={isPriority ? 'high' : undefined}
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/5 to-transparent" />
          <span className={`absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.08em] text-white shadow-lg ${badgeClass}`}>
            {badgeIcon}
            {badgeLabel}
          </span>
          <div className="absolute inset-x-0 bottom-0 p-3 text-white sm:p-4">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/75">{featuredItem.city || 'Nepal'}</p>
            <p className="mt-1 line-clamp-1 text-sm font-extrabold sm:text-base">{featuredItem.title}</p>
            <p className="mt-1 text-sm font-bold text-amber-300">NPR {Number(featuredItem.price || 0).toLocaleString('en-IN')}</p>
          </div>
        </a>
        {supportingItems.length > 0 && (
          <div className="col-span-2 flex flex-col gap-2 sm:col-span-1 sm:translate-y-3">
            {supportingItems.map((item) => (
              <a
                key={item.id}
                href={`/listing/${encodeURIComponent(item.id)}`}
                onClick={(event) => interceptNavigation(event, () => handleCardClick(item))}
                className="group flex min-w-0 items-center gap-2 rounded-xl border border-white/80 bg-white/95 p-2 shadow-lg shadow-slate-900/10 backdrop-blur transition hover:-translate-y-0.5"
              >
                <ListingImage
                  src={getItemImages(item)[0] || '/logo.png'}
                  alt=""
                  loading="lazy"
                  className="h-11 w-11 shrink-0 rounded-lg object-cover sm:h-12 sm:w-12"
                />
                <span className="min-w-0">
                  <span className="block truncate text-[11px] font-bold text-slate-800">{item.title}</span>
                  <span className="mt-1 block text-[10px] font-extrabold text-orange-700">NPR {Number(item.price || 0).toLocaleString('en-IN')}</span>
                </span>
              </a>
            ))}
          </div>
        )}
      </div>
    );
  };

  const filteredClicksByDate = clickLogs.filter(log => {
    if (!clickDateFilter) return true;
    if (!log.created_at) return false;
    const logDate = new Date(log.created_at).toISOString().split('T')[0];
    return logDate === clickDateFilter;
  });

  useEffect(() => {
    const pathname = window.location.pathname;
    let title = HOME_PAGE_METADATA.title;
    let description = HOME_PAGE_METADATA.description;
    let image = pathname === '/' ? `${SITE_URL}/logo.png` : undefined;
    let structuredData = pathname === '/' ? HOME_PAGE_STRUCTURED_DATA : null;
    let noindex = false;
    let openGraphType = 'website';

    const listingMatch = pathname.match(/^\/listing\/([^/]+)\/?$/);
    const categoryMatch = pathname.match(/^\/category\/([^/]+)\/?$/);
    const locationMatch = pathname.match(/^\/location\/([^/]+)\/?$/);

    if (pathname === '/privacy-policy') {
      title = 'Privacy Policy | Kinmel Nepal';
      description = 'Read the Kinmel Nepal privacy policy and learn how marketplace information is handled.';
    } else if (listingMatch) {
      const item = selectedItem && String(selectedItem.id) === decodePathSegment(listingMatch[1])
        ? selectedItem
        : null;
      if (item) {
        const metadata = listingPageMetadata(item);
        title = metadata.title;
        description = metadata.description;
        image = getListingImages(item)[0];
        openGraphType = 'product';
        if (!item.is_approved || String(item.status || 'Active').toLowerCase() !== 'active') {
          noindex = true;
        } else {
          structuredData = {
            '@context': 'https://schema.org',
            '@type': 'Product',
            name: item.title,
            description: item.description || metadata.description,
            image: getListingImages(item),
            offers: {
              '@type': 'Offer',
              url: metadata.url,
              price: Number(item.price),
              priceCurrency: 'NPR',
              itemCondition: listingCondition(item),
              availability: 'https://schema.org/InStock',
            },
          };
        }
      } else {
        title = 'Listing unavailable | Kinmel Nepal';
        description = 'This listing is no longer available. Browse active listings on Kinmel Nepal.';
        noindex = true;
      }
    } else if (categoryMatch) {
      const category = categoryFromSlug(decodePathSegment(categoryMatch[1]));
      if (category) {
        ({ title, description } = categoryPageMetadata(category));
        const categoryListings = filteredListings
          .filter((item) => item.is_approved
            && String(item.status || 'Active').toLowerCase() === 'active')
          .slice(0, 100);
        structuredData = {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: title,
          description,
          url: canonicalUrl(pathname, SITE_URL),
          mainEntity: {
            '@type': 'ItemList',
            itemListElement: categoryListings.map((item, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              url: `${SITE_URL}/listing/${encodeURIComponent(item.id)}`,
              name: item.title,
            })),
          },
        };
      } else {
        title = 'Category not found | Kinmel Nepal';
        noindex = true;
      }
    } else if (locationMatch) {
      const locationSlug = decodePathSegment(locationMatch[1]);
      const city = listings.find((item) => slugify(item.city || '') === locationSlug)?.city;
      if (city) {
        ({ title, description } = categoryPageMetadata('All', city));
        const locationListings = filteredListings
          .filter((item) => item.is_approved
            && String(item.status || 'Active').toLowerCase() === 'active')
          .slice(0, 100);
        structuredData = {
          '@context': 'https://schema.org',
          '@type': 'CollectionPage',
          name: title,
          description,
          url: canonicalUrl(pathname, SITE_URL),
          mainEntity: {
            '@type': 'ItemList',
            itemListElement: locationListings.map((item, index) => ({
              '@type': 'ListItem',
              position: index + 1,
              url: `${SITE_URL}/listing/${encodeURIComponent(item.id)}`,
              name: item.title,
            })),
          },
        };
      } else if (!loading) {
        title = 'Location not found | Kinmel Nepal';
        noindex = true;
      }
    }

    const canonical = canonicalUrl(pathname, SITE_URL);
    document.title = title;
    updateMeta('meta[name="description"]', { name: 'description', content: description });
    updateMeta('meta[name="robots"]', { name: 'robots', content: noindex ? 'noindex, nofollow' : 'index, follow' });
    updateMeta('meta[property="og:type"]', { property: 'og:type', content: openGraphType });
    updateMeta('meta[property="og:title"]', { property: 'og:title', content: title });
    updateMeta('meta[property="og:description"]', { property: 'og:description', content: description });
    updateMeta('meta[property="og:url"]', { property: 'og:url', content: canonical });
    updateMeta('meta[name="twitter:card"]', { name: 'twitter:card', content: image ? 'summary_large_image' : 'summary' });
    updateMeta('meta[name="twitter:title"]', { name: 'twitter:title', content: title });
    updateMeta('meta[name="twitter:description"]', { name: 'twitter:description', content: description });
    if (image) {
      updateMeta('meta[property="og:image"]', { property: 'og:image', content: image });
      updateMeta('meta[name="twitter:image"]', { name: 'twitter:image', content: image });
    } else {
      document.head.querySelector('meta[property="og:image"]')?.remove();
      document.head.querySelector('meta[name="twitter:image"]')?.remove();
    }
    updateLink('canonical', canonical);

    let jsonLd = document.getElementById('kinmel-jsonld');
    if (structuredData) {
      if (!jsonLd) {
        jsonLd = document.createElement('script');
        jsonLd.id = 'kinmel-jsonld';
        jsonLd.type = 'application/ld+json';
        document.head.appendChild(jsonLd);
      }
      jsonLd.textContent = JSON.stringify(structuredData).replace(/</g, '\\u003c');
    } else {
      jsonLd?.remove();
    }
  }, [filteredListings, listings, loading, selectedItem]);

  if (isPrivacyPage) {
    return (
      <PrivacyPolicyPage
        onBack={() => {
          window.history.pushState({}, '', '/');
          setIsPrivacyPage(false);
        }}
      />
    );
  }

  if (
    /^\/listing\/[^/]+\/?$/.test(window.location.pathname)
    && !loading
    && !pendingUrlListingId
    && !selectedItem
  ) {
    return (
      <main className="mx-auto min-h-screen max-w-3xl px-5 py-16 text-slate-900">
        <h1 className="text-3xl font-black">This listing is no longer available</h1>
        <p className="mt-3 text-slate-600">It may have been removed or is awaiting approval. Browse active listings instead:</p>
        <ul className="mt-6 space-y-3">
          {filteredListings.slice(0, 8).map((item) => (
            <li key={item.id}>
              <a
                href={`/listing/${encodeURIComponent(item.id)}`}
                onClick={(event) => interceptNavigation(event, () => handleCardClick(item))}
                className="font-semibold text-orange-700 underline"
              >
                {item.title} · NPR {Number(item.price).toLocaleString('en-IN')} · {item.city || 'Nepal'}
              </a>
            </li>
          ))}
        </ul>
        <a href="/" onClick={(event) => {
          event.preventDefault();
          window.history.pushState({}, '', '/');
          setSelectedItem(null);
          setSelectedCategory('All');
          setSelectedLocation('');
          changeAppMode('buysell');
        }} className="mt-8 inline-block font-bold text-orange-700">Browse all categories</a>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans pb-20 md:pb-0">
      <header className="sticky top-0 z-50 border-b border-slate-200 bg-white shadow-sm shadow-slate-900/[0.04]">
        <div className="mx-auto flex min-h-[4.5rem] max-w-[1440px] items-center gap-3 px-3 py-2 sm:px-5 lg:px-8">
          <div className="flex shrink-0 items-center gap-2.5">
            <div className="min-w-0">
              {user && (
                <div className="mb-0.5 truncate text-[10px] font-semibold leading-none text-slate-500">
                  Hello! {user.user_metadata?.full_name || user.email?.split('@')[0]}
                </div>
              )}
              <a
                href="/"
                onClick={(event) => {
                  event.preventDefault();
                  setSearchTerm('');
                  setSelectedCategory('All');
                  setSelectedLocation('');
                  setShowAllListings(false);
                  setCurrentView('marketplace');
                  window.history.pushState({}, '', '/');
                  fetchListings();
                }}
                title="Browse all listings"
                className="flex items-center gap-2 leading-tight"
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-600 text-lg font-black text-white shadow-sm shadow-orange-600/20">K</span>
                <span className="text-xl font-extrabold tracking-tight text-slate-900 md:text-[1.35rem]">Kinmel</span>
              </a>
            </div>

            {appMode && (
              <button
                onClick={() => changeAppMode(appMode === 'rental' ? 'buysell' : 'rental')}
                aria-label={`Switch from ${appMode === 'rental' ? 'rental' : 'buy and sell'} mode`}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-2 text-[10px] font-bold text-slate-600 transition hover:border-orange-200 hover:text-orange-700 sm:px-2.5 sm:text-[11px]"
              >
                {appMode === 'rental' ? <Home size={14} /> : <ShoppingBag size={14} />}
                <span className="hidden sm:inline">{appMode === 'rental' ? 'Rental' : 'Buy / Sell'}</span>
                <span className="sm:hidden">Mode</span>
              </button>
            )}
          </div>

          <label className="relative hidden h-12 w-40 shrink-0 items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 shadow-sm lg:flex">
            <MapPin size={18} className="shrink-0 text-orange-600" />
            <select
              aria-label="Filter listings by location"
              value={selectedLocation || ''}
              onChange={handleHeaderLocationChange}
              className="h-full min-w-0 flex-1 appearance-none bg-transparent pr-4 text-sm font-semibold text-slate-700 outline-none"
            >
              <option value="">Nepal</option>
              {selectedLocation && !locationOptions.some(([slug]) => slug === selectedLocation) && (
                <option value={selectedLocation}>{selectedLocation.replace(/-/g, ' ')}</option>
              )}
              {locationOptions.map(([slug, city]) => (
                <option key={slug} value={slug}>{city}</option>
              ))}
            </select>
            <ChevronDown size={15} className="pointer-events-none absolute right-3 text-slate-400" />
          </label>

          <div className="hidden min-w-0 flex-1 items-center md:flex">
            <div className="flex h-12 min-w-0 w-full max-w-[38rem] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm transition focus-within:border-orange-300 focus-within:ring-4 focus-within:ring-orange-100">
              <label className="relative flex w-28 shrink-0 items-center border-r border-slate-200 bg-slate-50">
                <span className="sr-only">Search category</span>
                <select
                  aria-label="Search category"
                  value={categories.includes(selectedCategory) ? selectedCategory : 'All'}
                  onChange={handleHeaderCategoryChange}
                  className="h-full w-full appearance-none bg-transparent pl-3 pr-7 text-xs font-semibold text-slate-700 outline-none"
                >
                  <option value="All">All</option>
                  {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                </select>
                <ChevronDown size={13} className="pointer-events-none absolute right-2 text-slate-400" />
              </label>
              <input
                type="search"
                placeholder="Search cars, homes, phones..."
                aria-label="Search listings"
                className="min-w-0 flex-1 bg-transparent px-4 text-sm text-slate-800 outline-none placeholder:text-slate-400"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
              />
              <span aria-hidden="true" className="flex w-12 shrink-0 items-center justify-center bg-orange-600 text-white">
                <Search size={19} />
              </span>
            </div>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
            <button
              onClick={handleInstallClick}
              aria-label="Install Kinmel app"
              title="Install app"
              className="hidden h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:border-orange-200 hover:bg-orange-50 hover:text-orange-700 xl:flex"
            >
              <Download size={17} />
            </button>

            {user && (
              <button
                onClick={() => setCurrentView(currentView === 'my-dashboard' ? 'marketplace' : 'my-dashboard')}
                aria-label="My dashboard"
                title="My dashboard"
                className={`hidden h-10 w-10 items-center justify-center rounded-xl transition xl:flex ${
                  currentView === 'my-dashboard' ? 'bg-orange-600 text-white' : 'border border-slate-200 text-slate-600 hover:border-orange-200 hover:text-orange-700'
                }`}
              >
                <UserCheck size={17} />
              </button>
            )}

            {isPrivileged && (
              <button
                onClick={() => {
                  setCurrentView(currentView === 'admin-dashboard' ? 'marketplace' : 'admin-dashboard');
                  if (currentView !== 'admin-dashboard') {
                    fetchClickLogs();
                    if (isOwner) fetchTeamMembers();
                  }
                }}
                aria-label="Control center"
                title="Control center"
                className={`relative hidden h-10 w-10 items-center justify-center rounded-xl transition xl:flex ${
                  currentView === 'admin-dashboard' ? 'bg-slate-900 text-white' : 'border border-slate-200 text-slate-600 hover:border-orange-200 hover:text-orange-700'
                }`}
              >
                <ShieldAlert size={17} />
                {pendingListings.length > 0 && currentView !== 'admin-dashboard' && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white ring-2 ring-white">
                    {pendingListings.length}
                  </span>
                )}
              </button>
            )}

            {user ? (
              <>
                <button
                  onClick={openCreateModal}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border-2 border-orange-500 bg-white px-3 text-xs font-extrabold uppercase tracking-wide text-slate-800 shadow-sm transition hover:bg-orange-50"
                >
                  <PlusCircle size={15} className="text-orange-600" /> Sell
                </button>
                <button
                  onClick={handleLogout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="hidden h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition hover:bg-rose-50 hover:text-rose-600 sm:flex"
                >
                  <LogOut size={18} />
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={openSignInModal}
                  className="hidden rounded-lg px-2 py-2 text-xs font-semibold text-slate-700 transition hover:text-orange-700 sm:inline-flex"
                >
                  Login
                </button>
                <button
                  onClick={openSignUpModal}
                  className="hidden rounded-xl border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-bold text-orange-700 transition hover:border-orange-300 hover:bg-orange-100 md:inline-flex"
                >
                  Register
                </button>
                <button
                  onClick={openSignInModal}
                  className="inline-flex h-10 items-center gap-1 rounded-xl bg-orange-600 px-3 text-xs font-extrabold uppercase tracking-wide text-white shadow-sm shadow-orange-600/20 transition hover:bg-orange-700 sm:px-3.5"
                >
                  <PlusCircle size={15} /> Sell
                </button>
              </>
            )}
          </div>
        </div>

        <div className="px-3 pb-3 md:hidden">
          <div className="relative mx-auto max-w-[1440px]">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400"><Search size={16} /></span>
            <input
              type="search"
              placeholder="Search listings..."
              aria-label="Search listings"
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-orange-300 focus:bg-white focus:ring-4 focus:ring-orange-100"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </div>
        </div>

        {currentView === 'marketplace' && (
          <nav aria-label="Marketplace categories" className="border-t border-slate-100">
            <div className="header-category-scroll mx-auto flex h-12 max-w-[1440px] items-center gap-2 overflow-x-auto px-3 sm:gap-3 sm:px-5 lg:px-8">
              <a
                href="#browse-listings"
                onClick={handleAllCategoriesNavigation}
                className="inline-flex shrink-0 items-center gap-1.5 border-r border-slate-200 pr-3 text-[11px] font-extrabold uppercase tracking-wide text-slate-800 sm:pr-4"
              >
                <LayoutGrid size={16} className="text-orange-600" />
                All Categories
                <ChevronDown size={13} className="text-slate-500" />
              </a>
              {categories.map((category) => (
                <a
                  key={category}
                  href={`/category/${slugify(category)}`}
                  onClick={(event) => handleCategoryNavigation(event, category)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold transition hover:text-orange-700 sm:text-xs ${
                    selectedCategory === category ? 'text-orange-700' : 'text-slate-600'
                  }`}
                >
                  <span aria-hidden="true" className="text-xs">{CATEGORY_ICONS[category]}</span>
                  {category}
                </a>
              ))}
              {hotSaleListings.length > 0 && appMode === 'buysell' && (
                <a href="#browse-listings" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-extrabold text-rose-600 transition hover:text-rose-700 sm:text-xs">
                  <Flame size={15} fill="currentColor" />
                  Hot Sales
                </a>
              )}
            </div>
          </nav>
        )}
      </header>

      {currentView === 'my-dashboard' && user ? (
        <main className="max-w-7xl mx-auto px-4 py-6 flex-1 w-full animate-fadeIn">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-gray-900">My Posted Ads</h1>
              <p className="text-xs md:text-sm text-gray-500">Manage active listings, review approval, or update product status.</p>
            </div>
            <button 
              onClick={() => setCurrentView('marketplace')} 
              className="text-xs bg-white border border-gray-300 px-3 py-2 rounded-xl font-medium hover:bg-gray-50"
            >
              ← Back
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden mb-8">
            <div className="px-4 md:px-6 py-3.5 border-b bg-gray-50 flex items-center justify-between">
              <h3 className="font-bold text-gray-800 text-sm md:text-base">Your Listings ({myUserListings.length})</h3>
              <button onClick={openCreateModal} className="bg-orange-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg">
                + Post New
              </button>
            </div>
            {myUserListings.length === 0 ? (
              <div className="p-10 text-center text-gray-400 text-xs md:text-sm">You haven't posted any ads yet.</div>
            ) : (
              <div className="divide-y">
                {myUserListings.map(item => {
                  const itemImgs = getItemImages(item);
                  return (
                    <div key={item.id} className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-gray-50 transition">
                      <div className="flex items-center space-x-3">
                        <ListingImage src={itemImgs[0]} alt={item.title} className="w-16 h-16 object-cover rounded-xl border shrink-0" />
                        <div>
                          <div className="flex items-center space-x-2 mb-1 flex-wrap gap-y-1">
                            <h4 className="font-bold text-gray-900 text-sm">{item.title}</h4>
                            {item.is_urgent && <span className="bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded">URGENT</span>}
                            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${item.status === 'Sold' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                              {item.status || 'Active'}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-orange-600">Rs. {item.price?.toLocaleString()} · {item.city} (Priority: {item.display_order ?? 0})</p>
                          <p className="text-[10px] text-gray-400 mt-0.5">
                            {item.is_approved ? <span className="text-green-600 font-semibold">Approved</span> : <span className="text-amber-600 font-semibold">Pending Review</span>}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 w-full sm:w-auto justify-end pt-2 sm:pt-0 border-t sm:border-0 border-gray-100">
                        <button 
                          onClick={() => openEditModal(item)}
                          className="bg-blue-50 hover:bg-blue-100 text-blue-600 text-xs font-bold px-3 py-1.5 rounded-xl transition flex items-center"
                        >
                          <Edit3 size={12} className="mr-1" /> Edit
                        </button>
                        <button 
                          onClick={() => handleToggleStatus(item)}
                          className={`text-xs font-bold px-3 py-1.5 rounded-xl transition ${
                            item.status === 'Sold' ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {item.status === 'Sold' ? 'Active' : 'Mark Sold'}
                        </button>
                        <button 
                          onClick={(e) => handleDeleteListing(e, item)} 
                          className="bg-red-50 hover:bg-red-100 text-red-600 text-xs font-bold px-2.5 py-1.5 rounded-xl transition"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </main>
      ) : currentView === 'admin-dashboard' && isPrivileged ? (
        <main className="max-w-7xl mx-auto px-4 py-6 flex-1 w-full animate-fadeIn">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-gray-900">Control Center ({userRole.toUpperCase()})</h1>
              <p className="text-xs md:text-sm text-gray-500">Approve pending ads and manage platform tools.</p>
            </div>
            <button onClick={() => setCurrentView('marketplace')} className="text-xs bg-white border border-gray-300 px-3 py-2 rounded-xl font-medium hover:bg-gray-50">
              ← Back
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <div className="bg-white p-4 md:p-6 rounded-2xl border border-gray-200 shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[10px] md:text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Pending Queue</p>
                <h3 className="text-2xl md:text-3xl font-black text-orange-600">{pendingListings.length}</h3>
              </div>
              <div className="p-3 bg-orange-50 text-orange-600 rounded-2xl"><CheckCircle2 size={20} /></div>
            </div>
            <div className="bg-white p-4 md:p-6 rounded-2xl border border-gray-200 shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[10px] md:text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Total Ad Clicks</p>
                <h3 className="text-2xl md:text-3xl font-black text-gray-900">{clickLogs.length}</h3>
              </div>
              <div className="p-3 bg-blue-50 text-blue-600 rounded-2xl"><MousePointerClick size={20} /></div>
            </div>
            <div className="bg-white p-4 md:p-6 rounded-2xl border border-gray-200 shadow-xs flex items-center justify-between">
              <div>
                <p className="text-[10px] md:text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Your Role</p>
                <h3 className="text-lg md:text-xl font-bold text-orange-600 capitalize">{userRole}</h3>
              </div>
              <div className="p-3 bg-red-50 text-red-600 rounded-2xl"><Users size={20} /></div>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden mb-6">
            <div className="px-4 md:px-6 py-3.5 border-b bg-blue-50/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <h3 className="font-bold text-gray-900 text-sm md:text-base flex items-center">
                <MousePointerClick size={16} className="mr-2 text-blue-600" /> Ad Clicks on Selected Date ({filteredClicksByDate.length})
              </h3>
              <div className="flex items-center space-x-2 w-full sm:w-auto">
                <span className="text-xs font-semibold text-gray-600 flex items-center"><Calendar size={14} className="mr-1 text-blue-600" /> Select Date:</span>
                <input 
                  type="date" 
                  value={clickDateFilter}
                  onChange={(e) => setClickDateFilter(e.target.value)}
                  className="border rounded-xl px-3 py-1.5 text-xs bg-white outline-none focus:ring-2 focus:ring-blue-500 font-semibold text-gray-800"
                />
              </div>
            </div>

            {filteredClicksByDate.length === 0 ? (
              <div className="p-8 text-center text-gray-400 text-xs">No ad clicks recorded for {clickDateFilter}.</div>
            ) : (
              <div className="divide-y max-h-[500px] overflow-y-auto">
                {filteredClicksByDate.map((log, idx) => (
                  <div key={idx} className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between text-xs hover:bg-gray-50/60 transition gap-2">
                    <div>
                      <h4 className="font-bold text-gray-900 text-sm">
                        {log.listings?.title || 'Deleted or Unknown Listing'}
                      </h4>
                      <p className="text-[11px] text-gray-500">
                        Rs. {log.listings?.price?.toLocaleString() || 'N/A'} · {log.listings?.city || 'N/A'} · <span className="text-orange-600 font-semibold">{log.listings?.category || 'General'}</span>
                      </p>
                    </div>
                    <div className="flex items-center space-x-3 w-full sm:w-auto justify-between sm:justify-end pt-1 sm:pt-0 border-t sm:border-0 border-gray-100">
                      <span className="font-medium text-gray-800 bg-gray-100 px-2.5 py-1 rounded-lg">
                        ✉️ {log.viewer_email || 'Guest Visitor'}
                      </span>
                      <span className="text-[10px] text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-lg font-bold">
                        {new Date(log.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {isOwner && (
            <div className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm md:p-6">
              <h3 className="mb-1 flex items-center text-sm font-bold text-slate-900 md:text-base">
                <Users size={17} className="mr-2 text-orange-600" /> Team access
              </h3>
              <p className="mb-4 text-xs leading-5 text-slate-500">
                Grant access to registered members or prepare a role for someone joining later.
              </p>
              
              <form onSubmit={handleAssignRoleFromApp} className="mb-5 flex flex-col gap-2.5 sm:flex-row">
                <input 
                  type="email" 
                  required 
                  placeholder="Email address"
                  aria-label="Team member email"
                  value={targetEmail}
                  onChange={(e) => setTargetEmail(e.target.value)}
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-orange-300 focus:bg-white focus:ring-4 focus:ring-orange-100"
                />
                <select 
                  aria-label="Role to grant"
                  value={assignedRoleSelect}
                  onChange={(e) => setAssignedRoleSelect(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-slate-700 outline-none focus:border-orange-300 focus:ring-4 focus:ring-orange-100"
                >
                  {ASSIGNABLE_TEAM_ROLES.map((role) => (
                    <option key={role.value} value={role.value}>{role.label}</option>
                  ))}
                </select>
                <button 
                  type="submit" 
                  disabled={updatingRole}
                  className="whitespace-nowrap rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-bold text-white shadow-sm shadow-orange-600/20 transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {updatingRole ? 'Saving…' : 'Grant access'}
                </button>
              </form>

              <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="flex justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 md:text-xs">
                  <span>Team member</span>
                  <span>Role and actions</span>
                </div>
                {teamMembersError ? (
                  <div className="flex flex-col items-center gap-2 p-5 text-center">
                    <p className="text-xs font-medium text-rose-700">Could not load team access: {teamMembersError}</p>
                    <button type="button" onClick={fetchTeamMembers} className="text-xs font-bold text-orange-700 hover:text-orange-800">Try again</button>
                  </div>
                ) : loadingTeamMembers ? (
                  <div className="p-5 text-center text-xs font-medium text-slate-500">Loading team access…</div>
                ) : teamMembers.length === 0 ? (
                  <div className="p-5 text-center text-xs text-slate-500">
                    No team roles or pending access grants.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 text-xs">
                    {teamMembers.map(member => (
                      <div key={member.id} className="flex items-center justify-between gap-3 px-3.5 py-3 transition hover:bg-slate-50/70">
                        <div className="min-w-0">
                          <span className="block truncate font-semibold text-slate-800">{member.email || member.id}</span>
                          <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${member.isPending ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700'}`}>
                            {member.isPending ? 'Pending sign-in' : 'Active'}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <select
                            aria-label={`Role for ${member.email}`}
                            value={member.role}
                            disabled={updatingMemberId === member.id || (member.id === user?.id && member.role === 'owner')}
                            onChange={(e) => handleUpdateMemberRole(member, e.target.value)}
                            className="max-w-32 rounded-lg border border-slate-200 bg-white px-2 py-2 text-[10px] font-semibold text-slate-700 outline-none transition focus:border-orange-300 focus:ring-2 focus:ring-orange-100 disabled:cursor-not-allowed disabled:bg-slate-100 md:max-w-none md:text-xs"
                          >
                            {!member.isPending && <option value="owner">Owner</option>}
                            {ASSIGNABLE_TEAM_ROLES.map((role) => (
                              <option key={role.value} value={role.value}>{role.label}</option>
                            ))}
                            {!member.isPending && <option value="user">Standard user</option>}
                          </select>
                          <button 
                            type="button"
                            aria-label={`Remove ${member.email} role`}
                            disabled={member.id === user?.id && member.role === 'owner'}
                            onClick={() => handleDeleteTeamMember(member)}
                            className="rounded-lg bg-rose-50 p-2 text-rose-600 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden mb-6">
            <div className="px-4 md:px-6 py-3 border-b bg-orange-50/70 flex items-center justify-between">
              <h3 className="font-bold text-gray-900 text-sm md:text-base flex items-center">
                <CheckCircle2 size={16} className="mr-2 text-orange-600" /> Pending Ads ({pendingListings.length})
              </h3>
            </div>
            {pendingListings.length === 0 ? (
              <div className="p-6 text-center text-gray-400 text-xs">No pending ads waiting for review.</div>
            ) : (
              <div className="divide-y">
                {pendingListings.map(item => {
                  const itemImgs = getItemImages(item);
                  return (
                    <div key={item.id} className="p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-gray-50 transition">
                      <div className="flex items-center space-x-3">
                        <ListingImage src={itemImgs[0]} alt={item.title} className="w-12 h-12 object-cover rounded-lg shrink-0" />
                        <div>
                          <h4 className="font-bold text-gray-900 text-xs md:text-sm">{item.title}</h4>
                          <p className="text-[10px] md:text-xs text-orange-600 font-semibold">Rs. {item.price?.toLocaleString()} · {item.city}</p>
                          <p className="text-[10px] text-gray-500 mt-0.5">
                            👤 Requested by: <span className="font-bold text-gray-800">{item.user_email || item.user_id || 'Unknown User'}</span>
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center space-x-2 w-full sm:w-auto justify-end">
                        {isEditor && (
                          <button onClick={() => openEditModal(item)} className="bg-blue-50 text-blue-600 text-xs font-bold px-2.5 py-1.5 rounded-xl">Edit</button>
                        )}
                        <button onClick={() => handleApproveListing(item.id)} className="bg-green-600 text-white text-xs font-bold px-3 py-1.5 rounded-xl shadow-xs">✓ Approve</button>
                        {isOwner && (
                          <button onClick={(e) => handleDeleteListing(e, item)} className="bg-red-50 text-red-600 text-xs font-bold px-2.5 py-1.5 rounded-xl">Delete</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <section className="mb-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-col gap-1 border-b border-slate-200 bg-slate-50 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between md:px-6">
              <div>
                <h3 className="font-bold text-slate-900 text-sm md:text-base">Hot Sales homepage features</h3>
                <p className="mt-1 text-[11px] text-slate-500">Select up to 6 approved, active buy/sell listings. Only owners and admins can change these selections.</p>
              </div>
              <span className="text-xs font-bold text-orange-700">{hotSaleListings.length} currently featured</span>
            </div>
            {hotSaleCandidates.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No approved active buy/sell listings are available to feature.</p>
            ) : (
              <div className="max-h-[30rem] divide-y divide-slate-100 overflow-y-auto">
                {hotSaleCandidates.map((item) => {
                  const atFeatureLimit = !item.is_hot_sale && hotSaleListings.length >= 6;
                  return (
                    <div key={item.id} className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <ListingImage
                          src={getItemImages(item)[0]}
                          alt=""
                          loading="lazy"
                          className="h-12 w-12 shrink-0 rounded-lg object-cover"
                        />
                        <div className="min-w-0">
                          <h4 className="truncate text-xs font-bold text-slate-900">{item.title}</h4>
                          <p className="mt-0.5 text-[10px] font-semibold text-orange-700">
                            NPR {Number(item.price || 0).toLocaleString('en-IN')} · {item.city || 'Nepal'}
                          </p>
                        </div>
                      </div>
                      <label className="flex shrink-0 items-center gap-2 text-xs font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(item.is_hot_sale)}
                          disabled={!isAdmin || updatingHotSaleId === item.id || atFeatureLimit}
                          onChange={() => handleToggleHotSale(item)}
                          className="h-4 w-4 rounded accent-orange-600 disabled:cursor-not-allowed"
                        />
                        Show in Hot Sales
                      </label>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      ) : (
        <main className="w-full flex-1 pb-10">
          <section className="relative isolate overflow-hidden bg-[#fff7ed]">
            <div className="pointer-events-none absolute -right-28 -top-36 h-[30rem] w-[30rem] rounded-full bg-orange-200/60 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-40 left-1/3 h-80 w-80 rounded-full bg-amber-100/80 blur-3xl" />
            <div className="relative mx-auto flex w-full max-w-[1440px] flex-col gap-0 px-5 pb-3 pt-0 sm:px-8 md:pb-3 md:pt-0 lg:px-12 lg:pb-4 lg:pt-0">
              <div className="relative h-20 w-full">
                {appMode && (
                  <div aria-hidden="true" className="hero-vehicle-layer pointer-events-none absolute z-10 overflow-hidden">
                    {appMode === 'buysell' && (
                      <>
                        <div className="hero-vehicle-runner hero-vehicle-car">
                          <svg viewBox="0 0 310 104" className="h-16 w-48 text-orange-600" fill="none">
                            <g className="hero-sale-flag">
                              <path d="M8 18Q54 28 96 18l29 16-29 17Q52 42 8 54Z" fill="#dc2626" />
                              <text x="18" y="33" fill="white" fontSize="12" fontWeight="900" letterSpacing="1">ON SALE</text>
                              <text x="18" y="47" fill="white" fontSize="10" fontWeight="900" letterSpacing="1">HURRY UP</text>
                            </g>
                            <path d="M124 35q10 3 18 12" stroke="#b91c1c" strokeDasharray="4 4" strokeWidth="3" />
                            <g className="hero-vehicle-body">
                              <path d="M137 62h10l15-25q5-8 15-8h46q11 0 17 9l17 24h8a10 10 0 0 1 10 10v8H128v-7q0-9 9-11Z" fill="currentColor" />
                              <path d="M165 34h15v20h-31l13-18q1-2 3-2Zm22 0h26q5 0 8 4l11 16h-45Z" fill="white" fillOpacity=".72" />
                              <circle cx="162" cy="81" r="11" fill="#1e293b" />
                              <circle cx="162" cy="81" r="5" fill="#cbd5e1" />
                              <circle cx="233" cy="81" r="11" fill="#1e293b" />
                              <circle cx="233" cy="81" r="5" fill="#cbd5e1" />
                            </g>
                          </svg>
                        </div>
                        <div className="hero-vehicle-runner hero-vehicle-bike">
                          <svg viewBox="0 0 310 104" className="h-16 w-48 text-slate-800" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="5">
                            <g className="hero-sale-flag">
                              <path d="M8 19Q54 28 96 18l29 16-29 17Q52 42 8 55Z" fill="#ea580c" stroke="none" />
                              <text x="18" y="33" fill="white" fontSize="12" fontWeight="900" letterSpacing="1" stroke="none">ON SALE</text>
                              <text x="18" y="47" fill="white" fontSize="10" fontWeight="900" letterSpacing="1" stroke="none">HURRY UP</text>
                            </g>
                            <path d="M124 35q11 3 18 12" stroke="#c2410c" strokeDasharray="4 4" strokeWidth="3" />
                            <g className="hero-vehicle-body">
                              <circle cx="174" cy="78" r="19" />
                              <circle cx="264" cy="78" r="19" />
                              <path d="m174 78 25-39 22 39h43l10-30M199 39h29m-7 39h-30m22 0-14-28m21-11 12 39M199 39h-14m49-3h21l8 12" strokeWidth="6" />
                              <path d="M205 48h31l16 10h-30l-17-10Zm-12-12h16l7 5h-20l-3-5Z" fill="currentColor" stroke="none" />
                              <circle cx="274" cy="48" r="4" fill="#fbbf24" stroke="none" />
                            </g>
                          </svg>
                        </div>
                      </>
                    )}
                    <div className="hero-vehicle-runner hero-banner-runner">
                      <svg viewBox="0 0 520 100" className="h-16 w-80" fill="none">
                        <g className="hero-sale-flag">
                          <path d="M12 21C110 10 220 30 337 19L354 42 337 65C220 54 110 74 12 62Z" fill="#dc2626" stroke="#991b1b" strokeWidth="3" />
                          <text className={`hero-banner-word ${appMode === 'rental' ? 'hero-banner-word-rent' : 'hero-banner-word-sale'}`} x="34" y="52" fill="white" fontSize="19" fontWeight="900" letterSpacing="1">
                            {appMode === 'rental' ? 'RENT EVERYTHING' : 'ON SALE'}
                          </text>
                          <text className="hero-banner-word hero-banner-word-hurry" x="34" y="52" fill="white" fontSize="19" fontWeight="900" letterSpacing="1">HURRY UP</text>
                        </g>
                        <path d="M351 42Q380 46 410 50" stroke="#92400e" strokeDasharray="5 4" strokeLinecap="round" strokeWidth="3" />
                        <g className="hero-puller-body">
                          <circle cx="459" cy="24" r="12" fill="#f2bf91" />
                          <path d="M447 23Q447 10 460 11Q471 12 471 22L466 18 457 20 451 18Z" fill="#1e293b" />
                          <circle cx="464" cy="25" r="1.5" fill="#1e293b" />
                          <path d="M450 38Q461 34 472 41L480 63 450 66 441 50Z" fill="#f97316" />
                          <path d="M451 43 430 48 410 50M470 44 488 49 498 44" stroke="#f2bf91" strokeLinecap="round" strokeWidth="7" />
                          <circle cx="410" cy="50" r="4" fill="#f2bf91" />
                          <path d="M451 64 466 64 469 75 453 77Z" fill="#1e3a8a" />
                          <path d="M455 75 441 84 426 82M466 75 482 81 497 77" stroke="#1e3a8a" strokeLinecap="round" strokeWidth="7" />
                          <path d="M426 82 418 82M497 77 505 75" stroke="#334155" strokeLinecap="round" strokeWidth="6" />
                        </g>
                      </svg>
                    </div>
                  </div>
                )}
              </div>

              <div className={`grid w-full gap-8 ${sideShowcaseItems.length > 0 ? 'md:grid-cols-2' : 'grid-cols-1'}`}>
                <div className="relative -mt-4 w-full max-w-2xl">
                  <div className="pointer-events-none absolute -left-5 top-8 h-24 w-24 rounded-[2rem] bg-amber-300/70 rotate-12 sm:-left-8" />
                  <div className="pointer-events-none absolute -right-3 bottom-5 h-32 w-32 rounded-full border-[18px] border-orange-200/80 sm:-right-6" />
                  {heroItems.length > 0 ? (
                    renderListingCollage(
                      heroItems,
                      appMode === 'rental' ? 'Rental picks' : 'Hot Sales',
                      appMode === 'rental'
                        ? 'bg-amber-500'
                        : 'hot-sales-hero-badge bg-gradient-to-r from-rose-600 to-orange-500 shadow-rose-900/25',
                      appMode === 'rental' ? <Home size={13} /> : <Flame size={13} fill="currentColor" />,
                      true
                    )
                  ) : (
                    <div className="relative mx-4 flex aspect-[1.4] items-center justify-center overflow-hidden rounded-[2rem] bg-gradient-to-br from-orange-500 via-orange-600 to-rose-700 p-8 shadow-2xl shadow-orange-950/20 sm:mx-8">
                      <div className="absolute -right-10 -top-10 h-56 w-56 rounded-full border-[28px] border-white/10" />
                      <div className="absolute -bottom-16 -left-12 h-60 w-60 rounded-full bg-amber-300/20 blur-2xl" />
                      <div className="relative text-center">
                        <img src="/logo.png" alt="Kinmel" className="mx-auto h-28 w-28 rounded-3xl bg-white p-2 shadow-xl sm:h-32 sm:w-32" />
                        <p className="mt-5 text-xl font-black tracking-tight text-white sm:text-2xl">Discover something good.</p>
                        <p className="mt-2 text-sm font-medium text-orange-100">Local listings, all in one place.</p>
                      </div>
                    </div>
                  )}
                </div>
                {sideShowcaseItems.length > 0 && (
                  <section
                    aria-label={appMode === 'rental' ? 'Recently added rentals' : 'Recently added vehicles'}
                    className="relative -mt-4 w-full max-w-2xl"
                  >
                    <div className="pointer-events-none absolute -left-5 top-8 h-24 w-24 rotate-12 rounded-[2rem] bg-amber-300/70 sm:-left-8" />
                    <div className="pointer-events-none absolute -right-3 bottom-5 h-32 w-32 rounded-full border-[18px] border-orange-200/80 sm:-right-6" />
                    <div className="relative">
                      {renderListingCollage(
                        sideShowcaseItems,
                        'Recently added',
                        'bg-orange-600',
                        appMode === 'rental' ? <Home size={13} /> : <span>{CATEGORY_ICONS.Vehicles}</span>
                      )}
                    </div>
                  </section>
                )}
              </div>
            </div>
          </section>

          <div className="mx-auto max-w-[1440px] px-4 py-4 sm:px-8 md:py-6 lg:px-12">
            <section id="browse-listings" aria-labelledby="listings-heading" className="scroll-mt-32">
              <div className="mb-5 flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-orange-700">
                    {appMode === 'rental' ? 'Local rentals' : 'Local marketplace'}
                  </p>
                  <h2 id="listings-heading" className="text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">
                    {selectedLocation
                      ? `Listings in ${listings.find((item) => slugify(item.city || '') === selectedLocation)?.city || selectedLocation}, Nepal`
                      : selectedCategory === 'All'
                        ? appMode === 'rental'
                          ? 'Rent locally in Dhangadhi, Kailali & Nepal'
                          : 'Buy & Sell in Dhangadhi, Kailali & Nepal'
                        : `${selectedCategory} in Nepal`}
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Sort listings"
                    value={sortMode}
                    onChange={(event) => setSortMode(event.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-600 shadow-sm outline-none transition focus:border-orange-300 focus:ring-2 focus:ring-orange-100"
                  >
                    <option value="recommended">Recommended</option>
                    <option value="newest">Newest first</option>
                    <option value="price-low">Price: low to high</option>
                    <option value="price-high">Price: high to low</option>
                  </select>
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 shadow-sm">
                    {filteredListings.length} {filteredListings.length === 1 ? 'listing' : 'listings'}
                  </span>
                </div>
              </div>

              {loading ? (
                <div className="rounded-3xl border border-slate-200 bg-white py-24 text-center text-sm font-medium text-slate-500">Loading items...</div>
              ) : listingsError ? (
                <div role="alert" className="rounded-3xl border border-rose-200 bg-white px-5 py-12 text-center shadow-sm">
                  <p className="text-sm font-bold text-slate-800">Could not load marketplace listings.</p>
                  <p className="mx-auto mt-2 max-w-xl break-words text-xs leading-5 text-rose-700">{listingsError}</p>
                  <button
                    type="button"
                    onClick={fetchListings}
                    className="mt-5 rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-orange-700"
                  >
                    Try again
                  </button>
                </div>
              ) : showCategoryShowcases && otherCategoryShowcases.length > 0 ? (
                <div className="space-y-8">
                  {otherCategoryShowcases.map(({ category, listings: categoryItems }) => {
                    const headingId = `recent-${slugify(category)}-heading`;
                    return (
                      <section key={category} aria-labelledby={headingId}>
                        <div className="mb-4 flex items-end justify-between gap-4">
                          <div>
                            <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-orange-700">Recently added</p>
                            <h3 id={headingId} className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
                              {category}
                            </h3>
                          </div>
                          <a
                            href={`/category/${slugify(category)}`}
                            onClick={(event) => handleCategoryNavigation(event, category)}
                            className="inline-flex shrink-0 items-center gap-1 text-xs font-bold text-orange-700 transition hover:text-orange-800"
                          >
                            View all <ArrowRight size={14} />
                          </a>
                        </div>
                        <div className="relative w-full max-w-2xl">
                          {renderListingCollage(
                            categoryItems,
                            'Recent',
                            'bg-orange-600',
                            <span>{CATEGORY_ICONS[category]}</span>
                          )}
                        </div>
                      </section>
                    );
                  })}
                </div>
              ) : filteredListings.length === 0 ? (
                <div className="rounded-3xl border border-slate-200 bg-white px-4 py-20 text-center shadow-sm">
                  <p className="mb-1 text-sm font-semibold text-slate-700">No items found here right now.</p>
                  <p className="text-xs text-slate-400">Post an ad or check back soon!</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 xl:gap-5">
                  {filteredListings.map(renderListingCard)}
                </div>
              )}
            </section>
          </div>
        </main>
      )}

      {appMode && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 z-40 px-4 py-2 flex items-center justify-around shadow-lg">
          <button 
            onClick={() => { setCurrentView('marketplace'); }}
            className={`flex flex-col items-center text-[10px] font-bold ${currentView === 'marketplace' ? 'text-orange-600' : 'text-gray-500'}`}
          >
            <Home size={18} className="mb-0.5" /> Home
          </button>
          
          <button 
            onClick={() => { changeAppMode(appMode === 'rental' ? 'buysell' : 'rental'); }}
            className="flex flex-col items-center text-[10px] font-bold text-gray-500"
          >
            <ShoppingBag size={18} className="mb-0.5" /> Switch Mode
          </button>

          {user && (
            <button 
              onClick={() => setCurrentView('my-dashboard')}
              className={`flex flex-col items-center text-[10px] font-bold ${currentView === 'my-dashboard' ? 'text-orange-600' : 'text-gray-500'}`}
            >
              <UserCheck size={18} className="mb-0.5" /> My Ads
            </button>
          )}

          {isPrivileged && (
            <button 
              onClick={() => {
                setCurrentView('admin-dashboard');
                fetchClickLogs();
                if (isOwner) fetchTeamMembers();
              }}
              className={`flex flex-col items-center text-[10px] font-bold relative ${currentView === 'admin-dashboard' ? 'text-orange-600' : 'text-gray-500'}`}
            >
              <ShieldAlert size={18} className="mb-0.5" /> Control
              {pendingListings.length > 0 && (
                <span className="absolute -top-1 right-2 bg-red-600 text-white text-[9px] w-3.5 h-3.5 rounded-full flex items-center justify-center">
                  {pendingListings.length}
                </span>
              )}
            </button>
          )}

          {user ? (
            <button 
              onClick={openCreateModal}
              className="flex flex-col items-center text-[10px] font-bold text-orange-600 bg-orange-50 px-3 py-1 rounded-xl"
            >
              <PlusCircle size={18} className="mb-0.5" /> Post Ad
            </button>
          ) : (
            <button 
              onClick={openSignInModal}
              className="flex flex-col items-center text-[10px] font-bold text-orange-600"
            >
              Sign In
            </button>
          )}
        </div>
      )}

      {selectedItem && (() => {
        const isItemOwnerOrStaff = Boolean(user && (selectedItem.user_id === user.id || isEditor));
        const { isSold: isItemSold, isUnavailable: isItemUnavailable } = getListingStatus(selectedItem);
        const isSavingSold = updatingSoldId === selectedItem.id;
        const showUndoHighlight = isItemSold && justMarkedSoldId === selectedItem.id;
        const similarActiveListings = listings
          .filter((item) => String(item.id) !== String(selectedItem.id)
            && item.is_approved
            && String(item.status || 'Active').toLowerCase() === 'active'
            && displayCategory(item.category) === displayCategory(selectedItem.category))
          .slice(0, 5);

        return (
          <div 
            onClick={closeSelectedItemModal} 
            className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4 cursor-pointer"
          >
            <div 
              onClick={(e) => e.stopPropagation()} 
              className="bg-white rounded-3xl max-w-lg w-full p-5 md:p-6 relative shadow-2xl max-h-[90vh] overflow-y-auto cursor-default"
            >
              <button 
                onClick={closeSelectedItemModal} 
                className="absolute top-4 right-4 text-gray-500 hover:text-gray-700 bg-gray-100 p-2 rounded-full transition z-10"
              >
                <X size={18} />
              </button>

              {(() => {
                const itemImgs = getItemImages(selectedItem);
                return (
                  <div className="mb-3">
                    <div className="rounded-2xl overflow-hidden relative shadow-inner">
                      <ImageSlider 
                        images={itemImgs} 
                        heightClass="h-52 md:h-60" 
                      />
                      {isItemUnavailable && (
                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center pointer-events-none z-20">
                          <span className="bg-red-600 text-white font-black text-base px-5 py-1.5 rounded-full uppercase tracking-wider">
                            {isItemSold ? 'SOLD' : 'UNAVAILABLE'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
                <span className="text-[10px] md:text-xs bg-orange-100 text-orange-700 px-2.5 py-0.5 rounded-lg font-bold">{selectedItem.category}</span>
                <div className="flex items-center space-x-1.5">
                  {selectedItem.is_urgent && <span className="bg-red-600 text-white text-[10px] font-black px-2 py-0.5 rounded">URGENT SALE</span>}
                  <span className={`text-[10px] md:text-xs font-bold px-2.5 py-0.5 rounded-full ${selectedItem.negotiable ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-700'}`}>
                    {selectedItem.negotiable ? 'Negotiable' : 'Fixed'}
                  </span>
                </div>
              </div>

              <h2 className="text-xl md:text-2xl font-black text-gray-900 mt-1 mb-0.5">{selectedItem.title}</h2>
              <div className="text-xl md:text-2xl font-black text-orange-600 mb-3">Rs. {selectedItem.price?.toLocaleString()}</div>

              <div className="flex items-center justify-between gap-2 mb-3 bg-gray-50 px-3 py-2 rounded-xl border border-gray-200/60">
                <span className="text-[11px] text-gray-500 truncate">
                  Link: <strong className="text-gray-700">/listing/{selectedItem.id}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyListingLink(selectedItem)}
                  className="inline-flex items-center text-xs font-bold text-orange-600 hover:text-orange-700 bg-white border border-orange-200 px-2.5 py-1 rounded-lg transition shrink-0"
                >
                  {copiedLink ? <><Check size={13} className="mr-1 text-green-600" /> Copied</> : <><Link2 size={13} className="mr-1" /> Copy Link</>}
                </button>
              </div>

              {isItemOwnerOrStaff && (
                <div className={`mb-4 p-3 rounded-2xl border flex items-center justify-between gap-2 flex-wrap ${
                  isItemSold ? 'bg-amber-50/80 border-amber-200' : 'bg-emerald-50/60 border-emerald-200/80'
                }`}>
                  <div className="text-xs">
                    <span className="font-bold text-gray-800 block">
                      {isItemUnavailable ? (isItemSold ? 'Marked as Sold' : 'Listing unavailable') : 'Listing is Active'}
                    </span>
                    <span className="text-[11px] text-gray-500">
                      {isItemUnavailable
                        ? 'This listing is not currently available to buyers.'
                        : 'Mark as sold once deal is completed.'}
                    </span>
                  </div>

                    {isItemUnavailable ? (
                    <button
                      type="button"
                      disabled={isSavingSold}
                      onClick={() => handleToggleStatus(selectedItem, 'Active')}
                      className={`inline-flex items-center text-xs font-bold px-3.5 py-2 rounded-xl transition shadow-2xs ${
                        showUndoHighlight
                          ? 'bg-amber-600 hover:bg-amber-700 text-white'
                          : 'bg-white hover:bg-emerald-50 text-emerald-700 border border-emerald-300'
                      }`}
                    >
                      <RotateCcw size={13} className="mr-1.5" />
                      {isSavingSold ? 'Updating...' : showUndoHighlight ? 'Undo Sold' : 'Mark Available'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSavingSold}
                      onClick={() => handleToggleStatus(selectedItem, 'Sold')}
                      className="inline-flex items-center text-xs font-bold bg-gray-900 hover:bg-gray-800 text-white px-3.5 py-2 rounded-xl transition shadow-2xs"
                    >
                      {isSavingSold ? 'Updating...' : 'Mark as Sold'}
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center text-xs md:text-sm text-gray-600 mb-4 flex-wrap gap-y-2 bg-gray-50 p-3 rounded-xl border border-gray-200/60">
                <span className="flex items-center mr-4 font-medium"><MapPin size={14} className="mr-1 text-orange-600" />{selectedItem.city || 'Nepal'}</span>
                {selectedItem.phone && <span className="flex items-center font-bold text-gray-900"><Phone size={14} className="mr-1 text-orange-600" />{selectedItem.phone}</span>}
              </div>
              <div className="bg-gray-50 rounded-2xl p-3.5 mb-5 border border-gray-200/60">
                <h4 className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Description</h4>
                <p className="text-xs md:text-sm text-gray-700 whitespace-pre-line leading-relaxed">{selectedItem.description || 'No description provided.'}</p>
              </div>
              {isItemUnavailable && (
                <section className="mb-5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <h3 className="text-sm font-bold text-amber-900">
                    {isItemSold ? 'This item has been sold' : 'This listing is no longer available'}
                  </h3>
                  <p className="mt-1 text-xs text-amber-800">Here are some similar active listings you can browse:</p>
                  {similarActiveListings.length ? (
                    <ul className="mt-2 space-y-2">
                      {similarActiveListings.map((item) => (
                        <li key={item.id}>
                          <a
                            href={`/listing/${encodeURIComponent(item.id)}`}
                            onClick={(event) => interceptNavigation(event, () => handleCardClick(item))}
                            className="text-xs font-semibold text-orange-800 underline"
                          >
                            {item.title} · NPR {Number(item.price).toLocaleString('en-IN')} · {item.city || 'Nepal'}
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-2 text-xs text-amber-800">No similar active listings are available right now.</p>
                  )}
                </section>
              )}
              <div className="flex items-center space-x-2.5">
                <a 
                  href={`https://wa.me/${selectedItem.phone ? selectedItem.phone.replace(/[^0-9]/g, '') : ''}`} 
                  target="_blank" 
                  rel="noopener noreferrer" 
                  className="flex-1 bg-green-600 hover:bg-green-700 text-white font-bold py-3 rounded-xl text-xs md:text-sm flex items-center justify-center shadow-sm"
                >
                  <MessageCircle size={16} className="mr-1.5" /> WhatsApp Chat
                </a>
                {selectedItem.phone ? (
                  <a href={`tel:${selectedItem.phone}`} className="bg-orange-600 hover:bg-orange-700 text-white px-5 py-3 rounded-xl text-xs md:text-sm font-bold flex items-center justify-center">
                    <Phone size={14} className="mr-1.5" /> Call
                  </a>
                ) : (
                  <button onClick={() => alert('Owner notified!')} className="bg-orange-600 text-white px-4 py-3 rounded-xl text-xs font-bold">
                    Notify
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-5 md:p-6 relative shadow-2xl max-h-[90vh] overflow-y-auto">
            <button onClick={() => setIsModalOpen(false)} className="absolute top-4 right-4 text-gray-400 bg-gray-100 p-2 rounded-full"><X size={18} /></button>
            <h2 className="text-lg md:text-xl font-black text-gray-900 mb-3">{editingItem ? 'Edit Listing' : 'Post a New Ad'}</h2>
            <form onSubmit={handleSaveListing} className="space-y-3">
              <div>
                <label className="block text-[11px] font-bold text-gray-600 mb-1">Item Title *</label>
                <input type="text" required placeholder="e.g. Concrete Mixer / Honda Dio" className="w-full border rounded-xl px-3 py-2 text-xs md:text-sm bg-gray-50/50 outline-none focus:ring-2 focus:ring-orange-500" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">Price (NPR) *</label>
                  <input type="number" required placeholder="e.g. 5000" className="w-full border rounded-xl px-3 py-2 text-xs md:text-sm bg-gray-50/50 outline-none focus:ring-2 focus:ring-orange-500" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} />
                </div>
                <div>
                  <label className="label block text-[11px] font-bold text-gray-600 mb-1">Category</label>
                  <select className="w-full border rounded-xl px-3 py-2 text-xs md:text-sm bg-gray-50/50 outline-none focus:ring-2 focus:ring-orange-500" value={newCategory} onChange={(e) => setNewCategory(e.target.value)}>
                    {categories.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">City / Location</label>
                  <input type="text" placeholder="e.g. Dhangadhi" className="w-full border rounded-xl px-3 py-2 text-xs md:text-sm bg-gray-50/50 outline-none focus:ring-2 focus:ring-orange-500" value={newCity} onChange={(e) => setNewCity(e.target.value)} />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1">Phone Number</label>
                  <input type="text" placeholder="e.g. 9812345678" className="w-full border rounded-xl px-3 py-2 text-xs md:text-sm bg-gray-50/50 outline-none focus:ring-2 focus:ring-orange-500" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 bg-orange-50/50 p-3 rounded-xl border border-orange-100">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">Urgent Sale Badge</label>
                  <label className="flex items-center cursor-pointer text-xs font-semibold text-red-600 pt-1">
                    <input 
                      type="checkbox" 
                      checked={newUrgent} 
                      onChange={(e) => setNewUrgent(e.target.checked)} 
                      className="mr-2 w-4 h-4 text-red-600 rounded focus:ring-red-500" 
                    />
                    Mark as Urgent
                  </label>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">Priority Order (0 = Top)</label>
                  <input 
                    type="number" 
                    placeholder="e.g. 1" 
                    className="w-full border rounded-xl px-3 py-1.5 text-xs bg-white outline-none focus:ring-2 focus:ring-orange-500 font-semibold"
                    value={newOrder} 
                    onChange={(e) => setNewOrder(e.target.value)} 
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-600 mb-1">Price Type</label>
                <div className="flex items-center space-x-4 pt-0.5">
                  <label className="flex items-center cursor-pointer text-xs font-semibold text-gray-700">
                    <input type="radio" name="negotiable" checked={newNegotiable === true} onChange={() => setNewNegotiable(true)} className="mr-1.5 text-orange-600" /> Negotiable
                  </label>
                  <label className="flex items-center cursor-pointer text-xs font-semibold text-gray-700">
                    <input type="radio" name="negotiable" checked={newNegotiable === false} onChange={() => setNewNegotiable(false)} className="mr-1.5 text-orange-600" /> Fixed Price
                  </label>
                </div>
              </div>
              
              <div>
                <label className="block text-[11px] font-bold text-gray-600 mb-1">Manage Photos</label>
                
                {existingImages.length > 0 && (
                  <div className="mb-2.5">
                    <span className="text-[10px] text-gray-500 font-semibold block mb-1">Existing Photos (Click × to remove):</span>
                    <div className="flex items-center space-x-2 overflow-x-auto pb-1 scrollbar-none">
                      {existingImages.map((url, idx) => (
                        <div key={idx} className="relative w-14 h-14 rounded-xl overflow-hidden border shrink-0 bg-gray-100 shadow-xs">
                          <ListingImage src={url} alt="Existing" className="w-full h-full object-cover" />
                          <button 
                            type="button"
                            onClick={() => handleRemoveExistingImage(idx)}
                            className="absolute top-0.5 right-0.5 bg-red-600 text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px] hover:bg-red-700 shadow"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 px-3 py-2 text-xs font-semibold text-gray-600 transition hover:bg-gray-50 focus-within:ring-2 focus-within:ring-orange-500">
                    <Camera size={16} className="text-orange-600" />
                    <span>Take photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="sr-only"
                      onChange={handleNewImageSelection}
                    />
                  </label>
                  <label className="flex min-h-14 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-gray-300 px-3 py-2 text-xs font-semibold text-gray-600 transition hover:bg-gray-50 focus-within:ring-2 focus-within:ring-orange-500">
                    <Upload size={16} className="text-orange-600" />
                    <span>Choose from gallery</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      className="sr-only"
                      onChange={handleNewImageSelection}
                    />
                  </label>
                </div>

                {imageFiles.length > 0 && (
                  <div className="mt-2">
                    <span className="text-[10px] text-gray-500 font-semibold block mb-1">New Uploads:</span>
                    <div className="flex items-center space-x-2 overflow-x-auto pb-1 scrollbar-none">
                      {imageFiles.map((file, idx) => (
                        <div key={idx} className="flex items-center bg-orange-50 text-orange-700 border border-orange-200 px-2 py-1 rounded-lg text-[10px] shrink-0">
                          <span className="truncate max-w-[100px] mr-1">{file.name}</span>
                          <button 
                            type="button" 
                            onClick={() => handleRemoveNewFile(idx)}
                            className="text-red-600 hover:text-red-800 font-bold ml-1"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-gray-600 mb-1">Description</label>
                <textarea rows="2.5" placeholder="Mention condition, terms..." className="w-full border rounded-xl px-3 py-2 text-xs md:text-sm bg-gray-50/50 outline-none focus:ring-2 focus:ring-orange-500" value={newDescription} onChange={(e) => setNewDescription(e.target.value)}></textarea>
              </div>
              <button type="submit" disabled={posting} className="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded-xl text-xs md:text-sm transition shadow-sm">
                {posting ? 'Uploading & Saving...' : (editingItem ? 'Save Changes' : 'Publish Listing')}
              </button>
            </form>
          </div>
        </div>
      )}

      <footer className="bg-white border-t mt-12 py-5 text-center text-xs text-gray-500 font-medium px-4">
        <p className="mb-1">Make deals by directly contacting the owner. For any assistance, our team is ready for you!</p>
        <p className="text-[10px] text-gray-400">
          © 2026 Kinmel Nepal ·{' '}
          <a
            href="/privacy-policy"
            onClick={(e) => {
              e.preventDefault();
              window.history.pushState({}, '', '/privacy-policy');
              setIsPrivacyPage(true);
              window.scrollTo(0, 0);
            }}
            className="underline underline-offset-2 hover:text-gray-600"
          >
            Privacy Policy
          </a>{' '}
          · Powered by Supabase &amp; Vercel
        </p>
      </footer>

      <SignInModal
        isOpen={isSignInModalOpen}
        notice={signInNotice}
        initialSignUp={signUpOnOpen}
        onClose={() => {
          setIsSignInModalOpen(false);
          setSignInNotice('');
          setSignUpOnOpen(false);
        }}
      />
    </div>
  );
}
