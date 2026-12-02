/* =========================================================
   Tonearm — renk paleti (Calcite)
   ---------------------------------------------------------
   Arayüzün tek ve sabit renk teması Calcite'tir. CSS renkleri
   css/base.css → :root tokenlarında. Burada, CSS'in ulaşamadığı ve
   JS'te çizilen parçaların (üretken kapaklar, plak + EQ sahnesi,
   avatarlar) aynı paletten renkleri var.
   ========================================================= */
(function (TA) {
  'use strict';

  TA.palette = {
    // üretken kapak sanatı: zemin/şekil renkleri, vurgu, koyu tonlar ve gölge
    art: { colors: ['#3C4044', '#DDDCDB', '#EDBF9B', '#FD7B41', '#2A2D30'], accent: '#FD7B41', dark: ['#3C4044', '#2A2D30'], shade: '#16171a' },
    // ana sayfadaki bulanık küreler
    orbs: ['#FD7B41', '#EDBF9B', '#3C4044', '#FD7B41', '#EDBF9B', '#C9C7C4'],
    // avatar [zemin, harf] çiftleri
    avatars: [['#FD7B41', '#2A1A12'], ['#EDBF9B', '#3C4044'], ['#3C4044', '#FD7B41'], ['#C4C2BF', '#3C4044']],
    // plak + pikap kolu + EQ çubukları (TA.musicScene, TA.discArt)
    scene: { vinyl: '#2A2D30', groove: '#FFFFFF', sheen: 0.15, label: '#FD7B41', label2: '#2A1A12', arm: '#E4E1DE', adapter: '#3C4044', bars: ['#E0A47A', '#EDBF9B', '#F5D6BD'] },
  };
})(window.TA);
